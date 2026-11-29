// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Clean Slate's report (pushModal(CLEAN_SLATE_REPORT_MODAL)): what it stopped, the checkouts left with uncommitted
// files, what it left running and what it could not stop, with Resume at the foot. The Needs you row opens it, and it
// opens on its own after a stop. It reads the record when it opens; a Resume that could not bring everything back
// reloads it, so it then lists what is still stopped and why.

import { cleanSlateHeadline, cleanSlateSections } from "@/app/cockpit/cleanslate";
import { CLEAN_SLATE_REPORT_MODAL, resumeCleanSlate, setReviveClosingReport } from "@/app/cockpit/cleanslateactions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { MOTION, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { DialogButton } from "@/app/modals/dialogbutton";
import { ModalShell } from "@/app/modals/modalshell";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import { Pause } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

type Load =
    | { state: "loading" }
    | { state: "none" }
    | { state: "error"; text: string }
    | { state: "ok"; data: CleanSlateData };

export function CleanSlateReportModal() {
    const [load, setLoad] = useState<Load>({ state: "loading" });
    const [resuming, setResuming] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    // closing plays the shell's exit first (open false), then takes the dialog off the stack, if it is still the top one:
    // popping at once unmounts the shell before its exit can run, and the dialog snaps away
    const [open, setOpen] = useState(true);
    const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const close = useCallback(() => {
        setOpen(false);
        if (exitTimer.current != null) {
            clearTimeout(exitTimer.current);
        }
        // an open pressed during the exit brings the dialog back: the timer is dropped and it stays on the stack
        setReviveClosingReport(() => {
            if (exitTimer.current != null) {
                clearTimeout(exitTimer.current);
                exitTimer.current = null;
            }
            setReviveClosingReport(null);
            setOpen(true);
        });
        exitTimer.current = setTimeout(
            () => {
                exitTimer.current = null;
                setReviveClosingReport(null);
                const stack = globalStore.get(modalsModel.modalsAtom);
                if (stack[stack.length - 1]?.displayName === CLEAN_SLATE_REPORT_MODAL) {
                    modalsModel.popModal();
                }
            },
            Math.round(MOTION.durExit * 1000) + 60
        );
    }, []);
    const failMotion = usePartMotion(springFoldHeight);

    const read = useCallback(async () => {
        try {
            const data = await RpcApi.CleanSlateGetCommand(TabRpcClient, { timeout: 5000 });
            setLoad(data ? { state: "ok", data } : { state: "none" });
        } catch (e) {
            setLoad({ state: "error", text: e instanceof Error ? e.message : String(e) });
        }
    }, []);
    useEffect(() => {
        fireAndForget(read);
    }, [read]);

    const resume = useCallback(async () => {
        setResuming(true);
        setFailure(null);
        const said = await resumeCleanSlate();
        setResuming(false);
        if (said.ok) {
            close();
            pushToast({ title: said.text, message: "", level: "info" });
            return;
        }
        setFailure(said.text);
        await read();
    }, [close, read]);

    // no Enter for Resume: the report opens on its own right after a stop, and an Enter meant for something else would
    // undo it. Resume is pressed on purpose (a click, or Tab to it)
    const canResume = load.state === "ok" && !resuming;

    return (
        <ModalShell open={open} onClose={close} align="center" className="w-full max-w-[560px]">
            <div className="flex max-h-[78vh] flex-col px-[22px] pt-[22px] pb-[18px]" data-clean-slate-report>
                <div className="flex items-start gap-3.5">
                    <div className="mt-px flex h-8 w-8 flex-none items-center justify-center rounded-[9px] border border-accent/30 bg-accent/12 text-accent">
                        <Pause size={15} strokeWidth={1.8} aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h2 className="text-[16px] font-bold leading-[1.3] tracking-[-0.015em] text-primary">
                            Clean Slate
                        </h2>
                        <div className="mt-[5px] text-[13px] leading-[1.5] text-ink-mid">
                            {load.state === "ok"
                                ? `${cleanSlateHeadline(load.data)} · since ${new Date(load.data.stoppedts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                                : load.state === "none"
                                  ? "No Clean Slate is in force."
                                  : load.state === "error"
                                    ? `Could not read the report: ${load.text}`
                                    : "Reading the report…"}
                        </div>
                    </div>
                </div>
                {load.state === "ok" && (
                    <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
                        {cleanSlateSections(load.data).map((s) => (
                            <section key={s.id} className="mt-3 first:mt-0" data-clean-slate-section={s.id}>
                                <h3
                                    className={cn(
                                        "mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em]",
                                        s.id === "failed"
                                            ? "text-error"
                                            : s.id === "trees"
                                              ? "text-warning"
                                              : "text-muted"
                                    )}
                                >
                                    {s.title}
                                </h3>
                                {s.lines.length === 0 ? (
                                    <div className="text-[12.5px] text-muted">Nothing was running.</div>
                                ) : (
                                    <ul className="flex flex-col gap-1">
                                        {s.lines.map((l) => (
                                            <li key={l.key} className="min-w-0 rounded-md bg-surface px-2.5 py-1.5">
                                                <div className="truncate text-[13px] text-primary" title={l.main}>
                                                    {l.main}
                                                </div>
                                                {l.detail && (
                                                    <div className="truncate text-[11.5px] text-muted" title={l.detail}>
                                                        {l.detail}
                                                    </div>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>
                        ))}
                    </div>
                )}
                {/* what a Resume could not bring back folds in under the sections, as an error arriving */}
                <AnimatePresence initial={false}>
                    {failure && (
                        <motion.div key="failure" {...failMotion}>
                            <div
                                className="mt-3 rounded-md border border-error/30 bg-error/10 px-2.5 py-1.5 text-[12.5px] text-error"
                                role="alert"
                            >
                                {failure}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
                <div className="mt-[18px] flex justify-end gap-2.5">
                    <DialogButton variant="secondary" hint={formatChordString("Escape")} onClick={close}>
                        Close
                    </DialogButton>
                    {load.state === "ok" && (
                        <DialogButton variant="primary" disabled={!canResume} onClick={() => fireAndForget(resume)}>
                            {resuming ? "Resuming…" : "Resume"}
                        </DialogButton>
                    )}
                </div>
            </div>
        </ModalShell>
    );
}

CleanSlateReportModal.displayName = "CleanSlateReportModal";
