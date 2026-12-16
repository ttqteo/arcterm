// jobqueue-usual: the Jobs popover's usual times (frontend/app/cockpit/jobqueue.ts usualLabel, turnLabel;
// jobqueuepanel.tsx). A running row whose command has three or more timed runs here says "usually ~1m" with the runs in
// its tooltip, and "longer than usual" in the warning ink once it ran past 1.5× that; the head of the queue says "turn in
// ~Ns" only while it waits on a busy slot (waitsonjob), never on memory. The times come from wavesrv's jobpeaks after
// real runs, which take minutes, so the snapshots are set through the dev hook window.__jobQueueInject; no job runs.
// The popover opens from the palette's Jobs row: the app bar has no Jobs chip at any width now (the warning chip shows
// only while the queue is held or warns), so there is nothing to click and no wide window to widen to.
// kit is scenarios.mjs's RT_KIT (polishWaitFor).

const NAME = "jobqueue-usual";
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

const PANEL = `document.querySelector("[data-job-queue-panel]")`;

// Mod+P, "Jobs", the row by its key (so another row ranked above it for the query cannot run instead)
const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
const PALETTE_TOGGLE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ${process.platform === "darwin" ? "metaKey" : "ctrlKey"}: true, bubbles: true }))`;
const PALETTE_CLOSE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`;
const JOBS_ROW = `${PALETTE_INPUT}?.closest('[role="dialog"]')?.querySelector('button[data-palette-key="cmd:jobs"]')`;
const PALETTE_TYPE = (text) => `(() => {
    const el = ${PALETTE_INPUT};
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${q(text)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
})()`;
// returns what went wrong, or null
async function openJobsFromPalette(h, polishWaitFor) {
    // Mod+P toggles, so a palette an earlier step left open is closed first
    if (await h.ev(`!!${PALETTE_INPUT}`)) {
        await h.ev(PALETTE_CLOSE);
        await polishWaitFor(h, `!${PALETTE_INPUT}`, 2000);
    }
    await h.ev(PALETTE_TOGGLE);
    if (!(await polishWaitFor(h, `!!${PALETTE_INPUT}`, 4000))) return "Mod+P did not open the palette";
    await h.ev(PALETTE_TYPE("Jobs"));
    if (!(await polishWaitFor(h, `!!${JOBS_ROW}`, 4000))) return "the palette has no Jobs row";
    await h.ev(`${JOBS_ROW}.click()`);
    return null;
}
const ROWS = `[...document.querySelectorAll("[data-job-queue-panel] [data-job-row]")].map((r) => {
    const usual = r.querySelector("[data-job-usual]");
    const box = (el) => el?.getBoundingClientRect();
    const src = r.querySelector("[data-job-source]");
    return {
        id: r.dataset.jobRow,
        source: src?.textContent ?? "",
        clipped: !!src && src.scrollWidth > src.clientWidth,
        // the usual time is drawn whole, inside the row
        usualWhole: !!usual && usual.scrollWidth <= usual.clientWidth + 1 && box(usual).right <= box(r).right + 0.5,
        usual: usual?.textContent?.replace(/^ · /, "") ?? null,
        over: usual?.dataset.jobUsual === "over",
        warnInk: !!usual?.classList.contains("text-warning"),
        title: usual?.title ?? null,
        turn: r.querySelector("[data-job-turn]")?.textContent?.replace(/^ · /, "") ?? null,
    };
})`;

// a snapshot: the typecheck running `ranMs` with five runs of about a minute, and the build queued behind it
function snapshot({ ranMs, reason, waitsonjob, label }) {
    return `(() => {
        const now = Date.now();
        return {
            slots: 1,
            mode: "slots",
            jobs: [
                {
                    id: "ju-run", name: "task check:ts", bytes: 3221225472, running: true, measured: true,
                    peaks: [2840611816], durs: [68, 72, 417, 61, 70],
                    queuedts: now - ${ranMs} - 2000, startedts: now - ${ranMs}${label ? `, engine: true, runid: "ju-fx-run", label: ${q(label)}` : ""},
                },
                {
                    id: "ju-head", name: "task tauri:build", bytes: 5368709120, position: 1, reason: ${q(reason)},
                    waitsonjob: ${waitsonjob}, durs: [186, 200, 175], queuedts: now - 20_000,
                },
            ],
        };
    })()`;
}

export default function ({ polishWaitFor }) {
    return [
        {
            name: NAME,
            surface: "cockpit",
            async arrange() {
                return {};
            },
            async assert(h) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok, detail });
                const inject = (opts) => h.ev(`(window.__jobQueueInject(${snapshot(opts)}), true)`);
                const rows = async () => h.ev(ROWS);
                const row = (all, id) => all.find((r) => r.id === id) ?? null;

                // 1. a run under its usual time: usually ~1m, the runs in the tooltip; the head waits on the slot
                await inject({ ranMs: 30_000, reason: "slot busy", waitsonjob: true });
                const fault = await openJobsFromPalette(h, polishWaitFor);
                const opened =
                    fault == null &&
                    (await polishWaitFor(
                        h,
                        `!!document.querySelector('[data-job-queue-panel] [data-job-row="ju-run"] [data-job-usual]')`,
                        3000
                    ));
                let all = await rows();
                let run = row(all, "ju-run");
                let head = row(all, "ju-head");
                await shot(h, "1-usual");
                rec(
                    "1. a running typecheck says usually ~1m, its five runs in the tooltip, and the head says its turn",
                    opened &&
                        run?.usual === "usually ~1m" &&
                        !run.over &&
                        !run.warnInk &&
                        /median of its last 5 runs here/.test(run.title ?? "") &&
                        /^turn in ~(30|40)s$/.test(head?.turn ?? "") &&
                        head?.usual == null,
                    q({ fault, run, head })
                );

                // 2. past 1.5× the usual: longer than usual in the warning ink; nothing ahead is due, so no turn
                await inject({ ranMs: 150_000, reason: "slot busy", waitsonjob: true });
                const longer = await polishWaitFor(
                    h,
                    `document.querySelector('[data-job-row="ju-run"] [data-job-usual]')?.dataset.jobUsual === "over"`,
                    3000
                );
                all = await rows();
                run = row(all, "ju-run");
                head = row(all, "ju-head");
                await shot(h, "2-longer");
                rec(
                    "2. a run at 2m 30s against a usual 1m 10s says longer than usual in the warning ink, and the head no turn",
                    longer && run?.usual === "longer than usual" && run.warnInk && head?.turn == null,
                    q({ run, head })
                );

                // 3. the head waits on memory: no turn, whatever the running job's time
                await inject({ ranMs: 30_000, reason: "memory pressure high, one at a time", waitsonjob: false });
                await polishWaitFor(
                    h,
                    `document.querySelector('[data-job-row="ju-run"] [data-job-usual]')?.dataset.jobUsual === "usual"`,
                    3000
                );
                all = await rows();
                head = row(all, "ju-head");
                await shot(h, "3-memory");
                rec(
                    "3. a head waiting on memory pressure shows its reason and no turn",
                    head?.turn == null && /memory pressure high/.test(head?.source ?? ""),
                    q({ head })
                );

                // 4. a long source label: the line truncates, the usual time is still in the row's text
                await inject({
                    ranMs: 30_000,
                    reason: "slot busy",
                    waitsonjob: true,
                    label:
                        "Verify · The handoff card names the chosen method in the words of the plan it hands over, and the review block under it says what the reviewer found",
                });
                await polishWaitFor(h, `${PANEL}?.textContent?.includes("Verify · The handoff card") === true`, 3000);
                all = await rows();
                run = row(all, "ju-run");
                await shot(h, "4-long-label");
                rec(
                    "4. a long run label truncates the source, and usually ~1m stays whole at the row's end",
                    run?.usual === "usually ~1m" && run.clipped && run.usualWhole,
                    q({ run })
                );
                return steps;
            },
            async teardown(h) {
                try {
                    await h.ev(
                        `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`
                    );
                    await h.ev("window.__jobQueueInject?.({ slots: 1, jobs: [] })");
                } catch (e) {
                    console.error(`${NAME} teardown: ${e?.message ?? e}`);
                }
            },
        },
    ];
}
