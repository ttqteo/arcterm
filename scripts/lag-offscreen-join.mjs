// Join the CPU samples of scripts/lag-offscreen-sampler.ps1 to the app's [lag] windows; print renderer/GPU/wavesrv % of
// a core per 10-minute window and per class of window (in use, idle in focus with held frames, locked, out of focus,
// quiet). Windows that span a renderer restart are dropped.
//   node scripts/lag-offscreen-join.mjs %TEMP%/arc-offscreen/cpu.csv %LOCALAPPDATA%/dev.arc.app/data/waveapp.log
import fs from "node:fs";
const [csvPath, logPath] = process.argv.slice(2);
const rows = fs
    .readFileSync(csvPath, "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => {
        const [t, locked, r, g, w, pids] = l.split(",");
        return { t: new Date(t.replace(" ", "T")).getTime(), locked: +locked, r: +r, g: +g, w: +w, pids };
    });
// per-interval deltas, valid only when the renderer set is unchanged and no counter went down
const deltas = [];
for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
        b = rows[i];
    const dt = (b.t - a.t) / 1000;
    const ok = a.pids === b.pids && b.r >= a.r && b.g >= a.g && b.w >= a.w && dt < 120;
    deltas.push({ t0: a.t, t1: b.t, dt, ok, locked: a.locked && b.locked, r: b.r - a.r, g: b.g - a.g, w: b.w - a.w });
}
const re =
    /^(\S+ \S+) \[fe-log\] \[lag\] last 10m, in (?:use|focus): (?:(\d+) slow frames|no slow).*?long frames \(>=50ms\) (\d+), ([\d.]+) s;(?: idle \(no input 2m\+\) (\d+) slow frames, ([\d.]+) s;)? out of focus (\d+) slow frames, ([\d.]+) s/;
const wins = [];
for (const line of fs.readFileSync(logPath, "utf8").split(/\r?\n/)) {
    const m = re.exec(line);
    if (!m) continue;
    const end = new Date(m[1].replace(" ", "T")).getTime();
    if (end < rows[0].t + 10 * 60e3 || end > rows[rows.length - 1].t) continue;
    const w = {
        end,
        at: m[1].slice(5, 16),
        useSlow: +(m[2] ?? 0),
        useLong: +m[3],
        idle: +(m[5] ?? 0),
        away: +m[7],
    };
    const inside = deltas.filter((d) => d.ok && d.t0 >= end - 10 * 60e3 && d.t1 <= end);
    const secs = inside.reduce((s, d) => s + d.dt, 0);
    if (secs < 300) continue;
    w.r = (100 * inside.reduce((s, d) => s + d.r, 0)) / secs;
    w.g = (100 * inside.reduce((s, d) => s + d.g, 0)) / secs;
    w.wv = (100 * inside.reduce((s, d) => s + d.w, 0)) / secs;
    w.lockedFrac = inside.filter((d) => d.locked).reduce((s, d) => s + d.dt, 0) / secs;
    // the old-format lines (before 1.18.12) count idle frames as "in focus" slow frames: a window with 300+ such
    // frames and no long frames under 200 ms is the same held state
    const heldInFocus = w.useSlow >= 300 && w.useLong - w.useSlow < 5;
    w.cls =
        w.lockedFrac > 0.5
            ? "locked"
            : w.idle >= 300 || heldInFocus
              ? "idle, in focus, held"
              : w.away >= 300
                ? "out of focus, held"
                : w.away >= 10 && w.useLong === 0
                  ? "out of focus, light"
                  : w.useLong > 0 || w.useSlow > 0
                    ? "in use"
                    : "quiet (no slow frames)";
    wins.push(w);
}
const f = (x) => x.toFixed(1).padStart(5);
for (const w of wins) {
    console.log(
        `${w.at}  r ${f(w.r)}%  gpu ${f(w.g)}%  srv ${f(w.wv)}%  use ${String(w.useLong).padStart(3)}/${String(w.useSlow).padStart(3)} idle ${String(w.idle).padStart(3)} away ${String(w.away).padStart(3)} lock ${w.lockedFrac.toFixed(1)}  ${w.cls}`
    );
}
console.log("\nclass                      n   renderer  gpu    wavesrv   (mean % of a core; renderer median, min-max)");
const by = {};
for (const w of wins) (by[w.cls] ??= []).push(w);
for (const [k, ws] of Object.entries(by)) {
    const mean = (key) => ws.reduce((s, w) => s + w[key], 0) / ws.length;
    const rs = ws.map((w) => w.r).sort((a, b) => a - b);
    const med = rs[Math.floor(rs.length / 2)];
    console.log(
        `${k.padEnd(25)} ${String(ws.length).padStart(3)}  ${f(mean("r"))}  ${f(mean("g"))}  ${f(mean("wv"))}   med ${f(med)}  ${f(rs[0])}-${f(rs[rs.length - 1])}`
    );
}
