// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Jobs chip and popover's logic (spec 2026-10-09-heavy-job-queue-design.md): what the chip says, when it warns, how
// the rows are ordered, worded and opened. The queue itself is wavesrv's (pkg/jobqueue); this is only how the cockpit
// reads its snapshot. jobqueuechip.tsx and jobqueuepanel.tsx draw it.

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { formatGB } from "@/app/view/agents/workercapacity";
import type { OpenTarget } from "@/app/view/jarvis/address";

/** A job that has waited this long makes the chip warn: whatever holds the slot is probably stuck. */
export const LONG_WAIT_MS = 5 * 60_000;

/** The roster fields a row needs to name or open the agent behind a job. */
export type JobAgent = Pick<AgentVM, "id" | "name" | "blockId">;

function runningCount(d: JobQueueData): number {
    return d.jobs.filter((j) => j.running).length;
}

/** The `wsh protect` job holding the machine (spec 2026-11-23-protect-job-design.md): every other heavy job waits on it
 * while it runs. null when none runs. */
export function protectedJob(d: JobQueueData | null): JobQueueJob | null {
    return d?.jobs.find((j) => j.running && j.protected) ?? null;
}

/** The chip's text, or null when nothing runs or waits and the chip is not drawn. A running Protect job says so first:
 * "Protected · 2 queued". */
export function chipLabel(d: JobQueueData): string | null {
    const running = runningCount(d);
    const queued = d.jobs.length - running;
    if (protectedJob(d) != null) {
        return queued > 0 ? `Protected · ${queued} queued` : "Protected";
    }
    if (running > 0 && queued > 0) {
        return `${running} · ${queued} queued`;
    }
    if (running > 0) {
        return `${running} running`;
    }
    return queued > 0 ? `${queued} queued` : null;
}

/** How the queue starts its jobs (pkg/jobqueue's Mode): `auto` (the default) starts each as RAM and CPU allow (one
 * heavy job per 6 CPU threads), `slots` counts them instead, `off` never waits. wavesrv sends one of the three. */
function paceText(d: JobQueueData): string {
    if (d.mode === "auto") {
        return "as RAM and CPU allow";
    }
    if (d.mode === "off") {
        return "queue off: each starts at once";
    }
    return d.slots === 1 ? "one at a time" : `${d.slots} at a time`;
}

/** The chip's tooltip. */
export function queueTitle(d: JobQueueData): string {
    const running = runningCount(d);
    const held = protectedJob(d);
    if (held != null) {
        return `Heavy jobs: protected: ${held.name} is running, every other heavy job waits until it exits (${d.jobs.length - running} queued)`;
    }
    return `Heavy jobs: ${running} running, ${d.jobs.length - running} queued (${paceText(d)}; set in the popover)`;
}

/** The popover's pace picker: Auto, a slot count or Off. */
export const PACE_CHOICES: readonly { value: string; label: string }[] = [
    { value: "auto", label: "Auto" },
    { value: "1", label: "1" },
    { value: "2", label: "2" },
    { value: "3", label: "3" },
    { value: "4", label: "4" },
    { value: "off", label: "Off" },
];

/** The picker's value: the slot count while the queue counts slots, else its mode; Auto before the first reading. */
export function paceValue(d: JobQueueData | null): string {
    if (d == null) {
        return "auto";
    }
    return d.mode === "auto" || d.mode === "off" ? d.mode : String(d.slots);
}

/** The picker's value as settings.json holds it: Auto unless the mode is off or slots; a slot count clamped to 1-4 the
 * way pkg/jobqueue's clampSlots reads it (unset or below 1 is 1). */
export function paceOfSettings(mode: string | undefined, slots: number | undefined): string {
    if (mode === "off") {
        return "off";
    }
    if (mode === "slots") {
        return String(Math.min(4, Math.max(1, slots ?? 1)));
    }
    return "auto";
}

/** The settings a picked value writes. A slot count writes the slots mode with it, so picking 2 after Auto counts
 * slots again. */
export function pacePatch(value: string): SettingsType {
    if (value === "auto" || value === "off") {
        return { "jobs:mode": value };
    }
    return { "jobs:mode": "slots", "jobs:slots": Number(value) };
}

/** How long the pause on at `now` (Unix ms) has left, in ms; null when none is on. wavesrv drops an ended pause at its
 * next tick, so the clock decides in the meantime. */
export function pauseLeft(d: JobQueueData | null, now: number): number | null {
    const until = d?.pauseduntil ?? 0;
    return until > now ? until - now : null;
}

/** "4h", "3h 12m", "58m": a pause's time left, rounded up to the minute so it never reads 0 while the pause is on. */
export function formatLeft(ms: number): string {
    const total = Math.max(1, Math.ceil(ms / 60_000));
    if (total < 60) {
        return `${total}m`;
    }
    const h = Math.floor(total / 60);
    return total % 60 === 0 ? `${h}h` : `${h}h ${total % 60}m`;
}

/** How long the chip stays up after a command ran without a slot, with nothing running, so the popover that says
 *  so can be opened. */
export const RECENT_BYPASS_MS = 30 * 60_000;

/** A command ran without a slot within RECENT_BYPASS_MS. */
export function recentBypass(d: JobQueueData | null, now: number): boolean {
    const last = d?.lastbypass;
    return (d?.bypassed ?? 0) > 0 && last != null && now - last.ts < RECENT_BYPASS_MS;
}

/** The chip shows only that commands ran without a slot: nothing runs, waits or is paused, and one did lately. */
export function bypassOnly(d: JobQueueData, now: number): boolean {
    return d.jobs.length === 0 && pauseLeft(d, now) == null && recentBypass(d, now);
}

/** Whether the queue is held (jobs:hold, Clean Slate): nothing queued starts until Release; running jobs finish. */
export function queueHeld(d: JobQueueData | null): boolean {
    return d?.held === true;
}

/** The chip's text while the queue is held: what still waits, else what still runs, else the bare word, so a held
 * queue is never forgotten even with nothing in it. */
function heldLabel(d: JobQueueData): string {
    const running = runningCount(d);
    const queued = d.jobs.length - running;
    if (queued > 0) {
        return `held · ${queued} queued`;
    }
    return running > 0 ? `held · ${running} running` : "held";
}

/** The chip's text: while the queue is held, that (heldLabel); while a pause is on, the time it has left (and what
 * runs), so a paused queue is never forgotten; else chipLabel, or, with the queue empty, "2 ran unqueued" for a while
 * after commands ran without a slot. */
export function chipText(d: JobQueueData, now: number): string | null {
    if (queueHeld(d)) {
        return heldLabel(d);
    }
    const left = pauseLeft(d, now);
    // a Protect job holds whatever the pause says
    if (left == null || protectedJob(d) != null) {
        return chipLabel(d) ?? (bypassOnly(d, now) ? `${d.bypassed} ran unqueued` : null);
    }
    const running = runningCount(d);
    return running > 0 ? `paused ${formatLeft(left)} · ${running} running` : `paused ${formatLeft(left)}`;
}

/** The chip's tooltip: the hold while the queue is held, the pause while one is on, else queueTitle. */
export function chipTitle(d: JobQueueData, now: number): string {
    if (queueHeld(d)) {
        return "Heavy jobs: queue held, nothing queued starts until you release it (Release in the popover); running jobs finish";
    }
    const left = pauseLeft(d, now);
    if (left == null || protectedJob(d) != null) {
        return bypassOnly(d, now)
            ? `Heavy jobs: ${bypassLine(d, now)}. The queue answered too late, so they ran at once (details in the popover)`
            : queueTitle(d);
    }
    return `Heavy jobs: queue paused for ${formatLeft(left)}, every job starts at once (resume in the popover)`;
}

/** The popover's Pause choices: how long the queue stays off. */
export const PAUSE_CHOICES: readonly { label: string; ms: number }[] = [
    { label: "1h", ms: 3_600_000 },
    { label: "4h", ms: 4 * 3_600_000 },
];

/** The settings a Pause writes: the queue off for `ms` from `now`; null (Resume) ends the pause. */
export function pausePatch(ms: number | null, now: number): SettingsType {
    return { "jobs:pauseuntil": ms == null ? 0 : now + ms };
}

/** The settings Release writes: the hold off. false rather than a missing key, which a settings merge would keep. */
export function releasePatch(): SettingsType {
    return { "jobs:hold": false };
}

/** Whether a queued job has waited past LONG_WAIT_MS at `now` (Unix ms). A running job has stopped waiting. */
export function longWait(d: JobQueueData, now: number): boolean {
    return d.jobs.some((j) => !j.running && now - j.queuedts > LONG_WAIT_MS);
}

/** Whether the Jobs chip warns: a job waited past LONG_WAIT_MS, or only bypasses ran. Never while the queue is held or a
 * Protect job runs: either keeps every queued job waiting on purpose, and that is not a stuck queue. */
export function queueWarns(d: JobQueueData, now: number): boolean {
    return !queueHeld(d) && protectedJob(d) == null && (longWait(d, now) || bypassOnly(d, now));
}

/** How long the queue's oldest waiting job has waited at `now`, in ms; null when none waits. */
export function oldestWait(d: JobQueueData, now: number): number | null {
    const waits = d.jobs.filter((j) => !j.running).map((j) => now - j.queuedts);
    return waits.length > 0 ? Math.max(...waits) : null;
}

/** "20s", "2m 14s", "1h 2m": the two largest units, nothing below a second. */
export function formatElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    if (total < 60) {
        return `${total}s`;
    }
    if (total < 3600) {
        return `${Math.floor(total / 60)}m ${total % 60}s`;
    }
    return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
}

/** The popover's footer when agent commands ran without a slot because the queue answered too late: "2 commands ran
 *  without a slot · last task check:ts, 4m ago"; null when none did since wavesrv started. */
export function bypassLine(d: JobQueueData | null, now: number): string | null {
    const n = d?.bypassed ?? 0;
    if (n <= 0) {
        return null;
    }
    const head = `${n} ${n === 1 ? "command" : "commands"} ran without a slot`;
    const last = d?.lastbypass;
    return last ? `${head} · last ${last.name}, ${formatElapsed(now - last.ts)} ago` : head;
}

/** What a row's RAM figure says about itself: the figure, a muted word after it ("measured" when wavesrv took it from the
 * command's own recent peaks, "est." when it is memgate's table number), and a tooltip that names the rule and the peaks
 * behind it (newest first), so "why this number" is one hover. `elsewhere` is a figure measured in another project. */
export function sizeLabel(job: JobQueueJob): { text: string; tag: string; title: string; measured: boolean } {
    const text = formatGB(job.bytes);
    if (!job.measured) {
        return { text, tag: "est.", title: `${text}: estimate (not measured yet)`, measured: false };
    }
    const peaks = job.peaks ?? [];
    const whose = job.elsewhere ? "measured in another project, max of its" : "max of the";
    let rule = `${text}: ${whose} recent runs × 1.2`;
    if (peaks.length > 0) {
        const runs = peaks.length === 1 ? "last run" : `last ${peaks.length} runs`;
        // one unit after the list ("1.8, 1.2, 0.9 GB"), not after each peak
        const list = peaks.map((p) => formatGB(p).replace(/ GB$/, "")).join(", ");
        rule = `${text}: ${whose} ${runs} × 1.2 (${list} GB)`;
        if (job.capped) {
            // wavesrv held the figure to a quarter of the RAM (jobpeaks.RAMShare): one mis-measured peak no longer
            // makes a job wait for RAM it will not use
            const uncapped = formatGB(Math.max(...peaks) * 1.2);
            const why = `${whose} ${runs} × 1.2 (${list} GB) is ${uncapped}`;
            return {
                text,
                tag: "capped",
                title: `${text}: capped at a quarter of this machine's RAM; ${why}`,
                measured: true,
            };
        }
    }
    return { text, tag: "measured", title: rule, measured: true };
}

/** The rows' order: running jobs first, a Protect job on top, then the longest-running, then the queue in the order it
 * will be served (a queued Protect job is already its head). */
export function ordered(jobs: JobQueueJob[]): JobQueueJob[] {
    return [...jobs].sort((a, b) => {
        if (a.running !== b.running) {
            return a.running ? -1 : 1;
        }
        if (a.running && !!a.protected !== !!b.protected) {
            return a.protected ? -1 : 1;
        }
        if (a.running) {
            return (a.startedts ?? 0) - (b.startedts ?? 0);
        }
        return (a.position ?? 0) - (b.position ?? 0);
    });
}

/** Who the job is for: an engine step with its run, or the agent whose shell asked. wavesrv does not know an agent's
 * display name, so it comes from the roster by block id; nor a run's title, which the caller passes once the run has
 * loaded (the short id stands in until then). */
export function sourceLabel(job: JobQueueJob, agents: readonly JobAgent[], runTitle?: string): string {
    if (job.runid) {
        const run = runTitle?.trim() || `Run ${job.runid.slice(0, 6)}`;
        return job.label ? `${run} · ${job.label}` : run;
    }
    return agents.find((a) => job.blockid && a.blockId === job.blockid)?.name ?? "an agent";
}

/** What the row's ↗ opens: its run, or its agent's tab; null when the job has neither (and the row has no ↗). */
export function openTargetFor(job: JobQueueJob, agents: readonly JobAgent[]): OpenTarget | null {
    if (job.runid) {
        return { kind: "run", runId: job.runid };
    }
    if (job.tabid) {
        return { kind: "agent", tabId: job.tabid };
    }
    const agent = agents.find((a) => job.blockid && a.blockId === job.blockid);
    return agent ? { kind: "agent", tabId: agent.id } : null;
}

/** The job an agent's block waits on: its queued job served first, or null when it has none waiting. A running job has
 * stopped waiting, and an engine step belongs to no block. */
export function queuedJobFor(d: JobQueueData | null, blockId: string | undefined): JobQueueJob | null {
    if (d == null || !blockId) {
        return null;
    }
    const waiting = d.jobs.filter((j) => !j.running && j.blockid === blockId);
    return ordered(waiting)[0] ?? null;
}

/** The engine step a run's task waits on: its Setup or its merge's Verify (a batch's Verify is each of its tasks'),
 * served first; null when none of the run's steps for it is waiting. */
export function queuedStepFor(d: JobQueueData | null, runId: string | undefined, taskId: string): JobQueueJob | null {
    if (d == null || !runId) {
        return null;
    }
    const waiting = d.jobs.filter((j) => !j.running && j.runid === runId && (j.taskids ?? []).includes(taskId));
    return ordered(waiting)[0] ?? null;
}

/** What a task's row says it is doing while its engine step waits: "verify queued", "setup queued", in place of a
 * Verify clock that runs while the command has not started. The step is the label's first part ("Verify · The handoff
 * card"); a bisect's Verify is still a Verify. Its place in line is the row's tag's to say. */
export function stepQueuedState(job: JobQueueJob): string {
    const step = (job.label ?? "").split(" · ")[0].trim().toLowerCase();
    return step ? `${step} queued` : "queued";
}

/** Every job a run waits on, in the order they will be served: its engine steps (by run id) and the commands of its
 * agents (by their block ids). */
export function runQueuedJobs(
    d: JobQueueData | null,
    runId: string | undefined,
    blockIds: ReadonlySet<string>
): JobQueueJob[] {
    if (d == null || !runId) {
        return [];
    }
    return ordered(d.jobs.filter((j) => !j.running && (j.runid === runId || (!!j.blockid && blockIds.has(j.blockid)))));
}

/** What a run's row says while any of its jobs waits, short so its line keeps its progress words: one job its place,
 * "#1" (the bare glyph when it has none), several their count, "×2". The tooltip opens with the words ("queued #1 · ",
 * "2 queued: ") and names each job. It warns once any has waited past LONG_WAIT_MS. Null with nothing waiting. */
export function runQueuedTag(
    jobs: readonly JobQueueJob[],
    now: number
): { label: string; title: string; warn: boolean } | null {
    if (jobs.length === 0) {
        return null;
    }
    if (jobs.length === 1) {
        return shortQueuedTag(jobs[0], now);
    }
    const names = jobs.map((j) => (j.label ? `${j.label} (${j.name})` : j.name));
    return {
        label: `×${jobs.length}`,
        title: `${jobs.length} queued: ${jobs.length} of this run's jobs wait their turn in the heavy-job queue: ${names.join(", ")}`,
        warn: jobs.some((j) => now - j.queuedts > LONG_WAIT_MS),
    };
}

/** The Agent tree's tag for one waiting job, short so it stays whole beside a row's columns: its place, "#1" (the bare
 * glyph when it has none), the words ("queued #1 · ") opening its tooltip. The header has room for queuedTag's words. */
export function shortQueuedTag(job: JobQueueJob, now: number): { label: string; title: string; warn: boolean } {
    const tag = queuedTag(job, now);
    const pos = job.position ?? 0;
    return { ...tag, label: pos > 0 ? `#${pos}` : "", title: `${tag.label} · ${tag.title}` };
}

/** What an agent's row and header say while its heavy command waits its turn: the head of the queue says why it waits
 * (the queue's reason is the head's), a job further back how many wait ahead of it. It warns past LONG_WAIT_MS, as the
 * chip does. */
export function queuedTag(job: JobQueueJob, now: number): { label: string; title: string; warn: boolean } {
    const pos = job.position ?? 0;
    // an engine step names itself first ("Verify · The handoff card: scripts/verify.mjs waits…")
    const title = `${job.label ? `${job.label}: ` : ""}${job.name} waits its turn in the heavy-job queue`;
    let why = "";
    if (pos > 1) {
        why = `${pos - 1} ${pos === 2 ? "job" : "jobs"} ahead of it`;
    } else if (pos === 1 && job.reason) {
        why = job.reason;
    }
    return {
        label: pos > 0 ? `queued #${pos}` : "queued",
        title: why ? `${title}: ${why}` : title,
        warn: now - job.queuedts > LONG_WAIT_MS,
    };
}

/** A command needs this many timed runs before the popover says how long it usually takes. */
export const USUAL_MIN_RUNS = 3;
/** Below this usual time a command is over before its "usually" would help, and the row says nothing. */
export const USUAL_MIN_MS = 30_000;
/** A running job past its usual time × this reads "longer than usual": the slowest runs of a typecheck take 4–6× its
 *  usual one, so past the usual itself would warn on every other run. */
export const LONGER_FACTOR = 1.5;

/** How long the job's command usually holds its slot here, in ms: the median of its last runs (wavesrv's `durs`), so
 *  one slow or cut-short run does not move it. null with fewer than USUAL_MIN_RUNS runs or under USUAL_MIN_MS. */
export function usualMs(job: JobQueueJob): number | null {
    const durs = (job.durs ?? []).filter((d) => d > 0);
    if (durs.length < USUAL_MIN_RUNS) {
        return null;
    }
    const sorted = [...durs].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const ms = median * 1000;
    return ms < USUAL_MIN_MS ? null : ms;
}

/** "~40s", "~2m", "~1h 5m": a usual time, rough on purpose. Under a minute it is rounded to 10 s, then to the minute. */
export function formatAbout(ms: number): string {
    const secs = Math.max(0, ms / 1000);
    if (secs < 55) {
        return `~${Math.max(10, Math.round(secs / 10) * 10)}s`;
    }
    const mins = Math.max(1, Math.round(secs / 60));
    return mins < 60 ? `~${mins}m` : `~${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ""}`;
}

/** What a running row says about its time: "usually ~1m", or "longer than usual" once it ran past the usual ×
 *  LONGER_FACTOR (`over`, drawn as a warning). The tooltip lists the runs it rests on. null for a queued job or one with
 *  no usual time. The clock is the caller's: wavesrv sends the runs once, never a countdown. */
export function usualLabel(job: JobQueueJob, now: number): { text: string; title: string; over: boolean } | null {
    const usual = usualMs(job);
    if (!job.running || usual == null) {
        return null;
    }
    const durs = (job.durs ?? []).filter((d) => d > 0);
    const list = durs.map((d) => formatElapsed(d * 1000)).join(", ");
    const title = `usually ${formatAbout(usual)}: the median of its last ${durs.length} runs here (${list}, newest first)`;
    const over = now - (job.startedts ?? job.queuedts) > usual * LONGER_FACTOR;
    return { text: over ? "longer than usual" : `usually ${formatAbout(usual)}`, title, over };
}

/** When the head of the queue should start: the soonest a running job is due to finish by its usual time, as "turn in
 *  ~40s". Only for the head whose wait ends with a running job (wavesrv's `waitsonjob`: a busy slot or CPU), never a
 *  wait on memory, a hold or a Protect job, whose end no run time tells. null when no running job has a usual time it
 *  has not passed yet: one past it may end any moment, and a guess would only be wrong. */
export function turnLabel(d: JobQueueData | null, job: JobQueueJob, now: number): string | null {
    if (d == null || job.running || job.position !== 1 || !job.waitsonjob) {
        return null;
    }
    let soonest: number | null = null;
    for (const r of d.jobs) {
        const usual = r.running ? usualMs(r) : null;
        if (usual == null) {
            continue;
        }
        const left = usual - (now - (r.startedts ?? r.queuedts));
        if (left > 0 && (soonest == null || left < soonest)) {
            soonest = left;
        }
    }
    return soonest == null ? null : `turn in ${formatAbout(soonest)}`;
}
