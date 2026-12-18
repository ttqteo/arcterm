// Frame timing that tells Chat's own cost from a busy machine (chat-redesign step 16).
//
// The step reads requestAnimationFrame intervals while blocks stream into Chat. Those intervals are wall time, so they
// measure the machine as much as the app: when other processes hold every CPU, the renderer's threads wait for one and
// the frames come late whatever Chat does. Run 8d84477f's round-2 Final read a p95 of 323 ms and a p50 of 41 ms with
// the header at 87-100% CPU, where the same code had read 13.5 ms in round 1.
//
// So the step also reads the machine's load over the same seconds as the frames. A sampler takes os.cpus() every
// LOAD_TICK_MS, and each tick says how much of the machine's CPU went to processes other than the page's renderer. Only
// the frames drawn while those others took at most OTHERS_MAX of the machine are judged against the bar. A sample with
// less than MIN_QUIET_MS of such time cannot say anything about Chat, and the step reports the load it read instead of
// a verdict. Chat's own cost shows in the frames of a quiet stretch as much as in a busy one; the machine's does not.

import { cpus as osCpus } from "node:os";

// a tick in which processes other than the page's renderer kept more than half of the machine's CPU busy: they share
// the cores with the renderer's main and compositor threads, which then wait for a core and draw late
export const OTHERS_MAX = 0.5;
// how often the sampler reads the machine: short enough that a burst of another process's work (a build starting) is
// a tick of its own and not averaged away over the whole sample
export const LOAD_TICK_MS = 250;
// the quiet time a sample needs before its frames can be judged: about 13 blocks landing 150 ms apart
export const MIN_QUIET_MS = 2000;
// fewer frames than this over the quiet time is a page that is not drawing
export const MIN_FRAMES = 30;

// busy and total ms summed over the machine's logical CPUs, from an os.cpus() list
export function cpuTotals(cpus) {
    let busy = 0;
    let idle = 0;
    for (const { times: t } of cpus) {
        busy += t.user + t.nice + t.sys + t.irq;
        idle += t.idle;
    }
    return { busy, total: busy + idle, cpus: cpus.length };
}

// Reads the machine's CPU totals now and every tickMs until stop(), which takes a last reading and returns them all:
// [{ at, busy, total, cpus }], at on now()'s clock.
export function startLoadSampler({ read = osCpus, now = () => performance.now(), tickMs = LOAD_TICK_MS } = {}) {
    const snaps = [];
    const take = () => snaps.push({ at: now(), ...cpuTotals(read()) });
    take();
    const timer = setInterval(take, tickMs);
    return {
        stop() {
            clearInterval(timer);
            take();
            return snaps;
        },
    };
}

// The machine's load between consecutive readings: [{ from, to, share }], share the busy part of the machine's CPU
// time (0 to 1), null when the counters did not move.
export function loadWindows(snaps) {
    const out = [];
    for (let i = 1; i < snaps.length; i++) {
        const a = snaps[i - 1];
        const b = snaps[i];
        const total = b.total - a.total;
        out.push({ from: a.at, to: b.at, share: total > 0 ? (b.busy - a.busy) / total : null });
    }
    return out;
}

const round1 = (v) => Math.round(v * 10) / 10;
const pct = (v) => Math.round(v * 100);

// p50, p95 and the worst of a list of intervals (ms), rounded to 0.1 ms; null for none
function intervalStats(ds) {
    if (ds.length === 0) return null;
    const d = [...ds].sort((x, y) => x - y);
    const at = (q) => d[Math.min(d.length - 1, Math.ceil(q * d.length) - 1)];
    return { p50: round1(at(0.5)), p95: round1(at(0.95)), worst: round1(d[d.length - 1]), raw95: at(0.95) };
}

// Judges one sample.
//   frames         the page's requestAnimationFrame timestamps, in order (page clock, ms)
//   offsetMs       added to a page time to put it on the sampler's clock
//   slackMs        how far that offset can be off: a frame this close to a busy tick counts as in it
//   windows        loadWindows() of the sampler's readings
//   span           { from, to }: the part of the sampler's clock the probe ran in
//   rendererShare  the share of the machine's CPU the page's renderer used over the span, taken out of every tick
//   barMs          the p95 frame interval a quiet machine must meet
// judged says the machine left the page MIN_QUIET_MS of quiet time; met, that the frames drawn in it meet the bar.
export function judgeFrames({ frames, offsetMs = 0, slackMs = 0, windows, span, rendererShare = 0, barMs }) {
    const ticks = windows.map((w) => {
        const others = w.share == null ? 1 : Math.max(0, w.share - rendererShare);
        return { ...w, others, quiet: others <= OTHERS_MAX };
    });
    const inSpan = ticks.filter((w) => w.to > span.from && w.from < span.to);
    let quietMs = 0;
    for (const w of inSpan) if (w.quiet) quietMs += Math.min(w.to, span.to) - Math.max(w.from, span.from);
    const judged = quietMs >= MIN_QUIET_MS;

    // a frame interval is quiet when the sampler covered all of it, and every tick it touches was quiet
    const first = ticks[0]?.from ?? Infinity;
    const last = ticks.at(-1)?.to ?? -Infinity;
    const quietBetween = (a, b) => {
        const lo = a - slackMs;
        const hi = b + slackMs;
        if (lo < first || hi > last) return false;
        return ticks.every((w) => w.to <= lo || w.from >= hi || w.quiet);
    };
    const all = [];
    const quiet = [];
    for (let i = 1; i < frames.length; i++) {
        const d = frames[i] - frames[i - 1];
        all.push(d);
        if (quietBetween(frames[i - 1] + offsetMs, frames[i] + offsetMs)) quiet.push(d);
    }
    const quietStats = intervalStats(quiet);
    const met = judged && quiet.length > MIN_FRAMES && quietStats != null && quietStats.raw95 <= barMs;

    const others = inSpan.map((w) => w.others).sort((x, y) => x - y);
    const strip = (s) => (s == null ? null : { p50: s.p50, p95: s.p95, worst: s.worst });
    return {
        judged,
        met,
        frames: all.length,
        quietFrames: quiet.length,
        quietMs: Math.round(quietMs),
        spanMs: Math.round(span.to - span.from),
        quiet: strip(quietStats),
        all: strip(intervalStats(all)),
        othersPct:
            others.length === 0
                ? null
                : { median: pct(others[Math.floor(others.length / 2)]), busiest: pct(others[others.length - 1]) },
        quietTicks: `${inSpan.filter((w) => w.quiet).length}/${inSpan.length}`,
    };
}
