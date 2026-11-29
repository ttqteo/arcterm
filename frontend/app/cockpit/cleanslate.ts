// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Clean Slate's words (docs/guide/cockpit.md "Dừng mọi agent một lần"): the confirm the palette row and Mod+Shift+Backspace
// open before the stop, the report dialog the Needs you row opens, and what a Resume says it did. Pure: the dialogs
// (cleanslatereport.tsx) and the actions (cleanslateactions.ts) draw and run them.

export function countNoun(n: number, noun: string): string {
    return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

export function bytesText(n: number): string {
    const mb = 1 << 20;
    if (n >= 1 << 30) {
        return `${(n / (1 << 30)).toFixed(1)} GB`;
    }
    return `${Math.round(n / mb)} MB`;
}

export interface CleanSlateConfirm {
    title: string;
    message: string;
    confirmLabel: string;
}

/** The confirm before a stop, counted by the stop's own rules (CleanSlatePreviewCommand). */
export function cleanSlateConfirm(p: CleanSlatePreviewData): CleanSlateConfirm {
    const parts: string[] = [];
    if (p.runs > 0) {
        parts.push(countNoun(p.runs, "run"));
    }
    if (p.agents > 0) {
        parts.push(countNoun(p.agents, "agent"));
    }
    const lines: string[] = [];
    if (parts.length === 0) {
        lines.push("No run or agent is running. Clean Slate still holds the job queue, so nothing queued starts.");
    } else {
        lines.push(`Stop ${parts.join(" and ")}?`);
        if (p.runs > 0) {
            lines.push("Runs are paused, never cancelled.");
        }
        if (p.agents > 0) {
            lines.push("Agents are put to sleep.");
        }
    }
    if (p.asking > 0) {
        lines.push(
            p.asking === 1
                ? "1 is asking you a question: it keeps its question for you."
                : `${p.asking} are asking you a question: each keeps its question for you.`
        );
    }
    if (p.working > 0) {
        lines.push(
            p.working === 1 ? "1 working turn is cancelled first." : `${p.working} working turns are cancelled first.`
        );
    }
    lines.push("Services keep running. Resume brings it all back.");
    if (p.inforce) {
        lines.push("A Clean Slate is already in force: this adds to it.");
    }
    return { title: "Clean Slate", message: lines.join(" "), confirmLabel: "Stop everything" };
}

/** The one line a stop's toast says. */
export function cleanSlateStoppedText(d: CleanSlateData): string {
    return `Stopped: ${countNoun(d.runs?.length ?? 0, "run")} paused, ${countNoun(d.agents?.length ?? 0, "agent")} asleep`;
}

export interface ReportLine {
    key: string;
    main: string;
    detail?: string;
}

export interface ReportSection {
    id: "stopped" | "trees" | "left" | "failed";
    title: string;
    lines: ReportLine[];
}

function shortId(id: string): string {
    return id.length > 8 ? id.slice(0, 8) : id;
}

/** The report dialog's sections, in the order the decision named them; a section with nothing to say is left out. */
export function cleanSlateSections(d: CleanSlateData): ReportSection[] {
    const out: ReportSection[] = [];
    const stopped: ReportLine[] = [];
    for (const r of d.runs ?? []) {
        stopped.push({
            key: `run:${r.runid}`,
            main: r.goal || `run ${shortId(r.runid)}`,
            detail: r.waspausedby
                ? `run · was paused by ${r.waspausedby}, now kept paused for you`
                : `run · paused${r.heldbytes ? `, ${bytesText(r.heldbytes)} freed` : ""}`,
        });
    }
    for (const a of d.agents ?? []) {
        const bits = ["agent"];
        if (a.asking) {
            bits.push("question kept");
        } else if (a.interrupted) {
            bits.push("turn cancelled");
        }
        if (a.freedbytes) {
            bits.push(`${bytesText(a.freedbytes)} freed`);
        }
        if (a.background?.length) {
            bits.push(`ended ${a.background.join(", ")}`);
        }
        stopped.push({ key: `agent:${a.tabid}`, main: a.name, detail: bits.join(" · ") });
    }
    if (d.heldqueue) {
        stopped.push({
            key: "queue",
            main: "Job queue held",
            detail: d.queuedjobs ? `${countNoun(d.queuedjobs, "job")} waiting` : "nothing waiting",
        });
    }
    out.push({ id: "stopped", title: "Stopped", lines: stopped });
    if (d.trees?.length) {
        out.push({
            id: "trees",
            title: "Uncommitted files",
            lines: d.trees.map((t) => ({
                key: `tree:${t.path}`,
                main: t.path,
                detail: `${t.branch || "detached"} · ${countNoun(t.changed, "file")} · ${(t.owners ?? []).join(", ")}`,
            })),
        });
    }
    if (d.left?.length) {
        out.push({
            id: "left",
            title: "Left running",
            lines: d.left.map((it, i) => ({
                key: `left:${i}`,
                main: it.name,
                detail: `${it.kind} · ${it.reason ?? ""}`,
            })),
        });
    }
    if (d.failed?.length) {
        out.push({
            id: "failed",
            title: "Could not stop or resume",
            lines: d.failed.map((it, i) => ({
                key: `failed:${i}`,
                main: it.name,
                detail: `${it.kind} · ${it.reason ?? ""}`,
            })),
        });
    }
    return out;
}

/** The report's headline: how much it stopped and freed. */
export function cleanSlateHeadline(d: CleanSlateData): string {
    let freed = 0;
    for (const r of d.runs ?? []) {
        freed += r.heldbytes ?? 0;
    }
    for (const a of d.agents ?? []) {
        freed += a.freedbytes ?? 0;
    }
    const line = `${countNoun(d.runs?.length ?? 0, "run")} paused, ${countNoun(d.agents?.length ?? 0, "agent")} asleep`;
    return freed > 0 ? `${line}, ${bytesText(freed)} freed` : line;
}

/** What a Resume says it did: the done text, or the failure that keeps the Clean Slate in force. */
export function cleanSlateResumeText(d: CleanSlateResumeData): { ok: boolean; text: string } {
    const back = `Resumed ${countNoun(d.runs?.length ?? 0, "run")}, woke ${countNoun(d.agents?.length ?? 0, "agent")}`;
    if (d.kept) {
        const failed = d.failed ?? [];
        const first = failed[0];
        const why = first ? `: ${first.name} (${first.reason ?? ""})` : "";
        return { ok: false, text: `${back}; ${countNoun(failed.length, "thing")} could not resume${why}` };
    }
    return { ok: true, text: `${back}. Clean Slate is over` };
}
