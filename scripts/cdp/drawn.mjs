// What a CDP step waits for before it reads something that moves only when the page draws a frame (a scroll event, a
// mouse move's :hover, a CSS fade, a spring run by JS frames). A step's fixed nap is wall-clock time, and a window that
// draws a frame every few hundred ms (the Final's is off screen, 17-76 a second) lets the nap pass with no frame at all:
// the step then reads the state before the frame that changes it. Spec:
// docs/superpowers/specs/2026-12-18-drawn-frame-waits-design.md. It goes after the step's nap and before its read; the
// read, the assertion and its bound stay as they are, and a state that never arrives still fails.

// frames the page draws after the call before it reads: a scroll event and a mouse move come with the first, an
// IntersectionObserver's callback is a task queued after it
export const DRAWN_FRAMES = 2;
// with a still probe: the frames on which its value must be the same, the last ones seen
export const STILL_FRAMES = 3;
// the most it waits; past it the step reads anyway, so a state that never arrives still fails
export const DRAWN_MAX_MS = 5000;

// A page expression (for h.ev) that resolves once the page has drawn DRAWN_FRAMES frames since it was called and, from
// then on, no finite animation (CSS transition or animation, Web Animation) runs under root and, when still is given, the
// value of still (JSON) was the same on the last STILL_FRAMES frames; or after DRAWN_MAX_MS, settled false.
// root is a page expression for an element or document (the default); one that evaluates to null waits for frames only.
// still is a page expression, read once a frame, for what getAnimations cannot see (motion's x, y, scale, height and
// width run by JS frames, a layout a ResizeObserver changes, a smooth scroll): the geometry the step then reads, never
// only text. It must not throw: a still that throws stops the frame loop, and the answer comes at DRAWN_MAX_MS with
// settled false. The answer's still is the last value read as JSON text, or null.
// An infinite animation (a spinner, a pulsing dot) never ends, so it is left out.
export function waitDrawnExpr(root = "document", still = null) {
    const stillGiven = still !== null;
    return `new Promise((resolve) => {
    const t0 = performance.now();
    const scope = ${root};
    const running = () =>
        (scope?.getAnimations?.({ subtree: true }) ?? [])
            .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity)).length;
    const seen = [];
    let n = 0;
    let over = false;
    const done = (settled) => {
        if (over) return;
        over = true;
        resolve({ frames: n, settled, ms: Math.round(performance.now() - t0), running: running(), still: seen.at(-1) ?? null });
    };
    const timer = setTimeout(() => done(false), ${DRAWN_MAX_MS});
    const tick = () => {
        if (over) return;
        n++;
        if (${stillGiven}) seen.push(JSON.stringify(${stillGiven ? still : "null"}));
        // with no still given, nothing is read and held is true
        const held = ${!stillGiven} || (seen.length >= ${STILL_FRAMES} && seen.slice(-${STILL_FRAMES}).every((v) => v === seen.at(-1)));
        if (n >= ${DRAWN_FRAMES} && running() === 0 && held) {
            clearTimeout(timer);
            return done(true);
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
})`;
}

// await h.ev(waitDrawnExpr(root, still)): { frames, settled, ms, running, still }. An h.ev error (a destroyed context)
// goes through, so the step reports it as it reports any other.
export async function waitDrawn(h, root = "document", still = null) {
    return h.ev(waitDrawnExpr(root, still));
}
