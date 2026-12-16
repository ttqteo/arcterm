// Whether the page under test is drawing. Windows tells WebView2 that a covered or minimized window needs no drawing,
// and the page then draws about one frame a second: every Page.captureScreenshot waits for a frame and runs out its time,
// so a run spends its whole budget on timeouts (run 0b3a8217's round 2 Final, 2026-12-16: 123-167 s a scenario, no
// result after 30 minutes). verify.mjs measures the frame rate before the first scenario, and again after a shot times
// out, and stops the run with this reason when the page is not drawing.

// a drawing page runs requestAnimationFrame at the display's rate (60 or more), and still well over this on a loaded
// machine; a page that is not drawing gets about 1
export const MIN_DRAW_FPS = 10;
export const DRAW_PROBE_MS = 1000;
// the probe's answer can be held back too (timers slow down in a page that is not drawing): past this it counts as no frame
export const DRAW_PROBE_TIMEOUT_MS = 5000;
// a page that has just booted or reloaded can stall for a moment: it is not drawing only when every try says so
export const DRAW_PROBE_TRIES = 3;
const DRAW_PROBE_GAP_MS = 500;

// counts the page's frames for DRAW_PROBE_MS. The timer ends it when no frame comes at all
export const FRAME_PROBE = `new Promise((resolve) => {
    let frames = 0;
    const t0 = performance.now();
    const done = () => resolve({ frames, ms: performance.now() - t0 });
    const tick = () => {
        frames++;
        if (performance.now() - t0 < ${DRAW_PROBE_MS}) requestAnimationFrame(tick);
        else done();
    };
    requestAnimationFrame(tick);
    setTimeout(done, ${DRAW_PROBE_MS + 500});
})`;

// Frames a second from one probe's answer: 0 for none.
export function drawRate(sample) {
    if (!sample || !(sample.ms > 0)) return 0;
    return Math.round((sample.frames / sample.ms) * 1000 * 10) / 10;
}

// The reason a run stops when the page is not drawing, the last line the engine reads.
export function notDrawingReason(fps, when) {
    return (
        `the page drew ${fps} frames a second ${when} (under ${MIN_DRAW_FPS}): its window is covered or minimized, ` +
        `so every screenshot would time out`
    );
}

// Measures the page's frame rate up to DRAW_PROBE_TRIES times and returns the best one, stopping at the first that
// draws. ev evaluates in the page; sleep waits.
export async function probeDrawing(ev, sleep, tries = DRAW_PROBE_TRIES) {
    let best = 0;
    for (let i = 0; i < tries; i++) {
        if (i > 0) await sleep(DRAW_PROBE_GAP_MS);
        const sample = await Promise.race([ev(FRAME_PROBE).catch(() => null), sleep(DRAW_PROBE_TIMEOUT_MS).then(() => null)]);
        best = Math.max(best, drawRate(sample));
        if (best >= MIN_DRAW_FPS) break;
    }
    return { fps: best, drawing: best >= MIN_DRAW_FPS };
}
