// What the notification-toasts scenario judges about toasts that arrive together: the page returns raw rects, sampled
// every animation frame, and these decide in Node whether two toasts ever shared a pixel. Pure: no CDP, no DOM.
//
// A toast as the page reports it, and a frame of them:
//     toast = { title, item, slot, overflow, opacity }
//         item     the rect of its [data-notification-item] card, { left, top, right, bottom } in px
//         slot     the rect of its [data-notification-slot], or null with no slot
//         overflow the slot's computed `overflow` that frame, or null with no slot
//         opacity  its effective opacity: the product of computed opacity from the card up to the stack
//     frame = { t, toasts }     t is ms since the change was made
// Titles are what tell one toast from another across frames, so a swap's toasts carry distinct ones.

// a toast with less opacity than this is not drawn as far as the eye can tell
const FADED = 0.01;
// two rects overlap when they share at least this many px in both axes: touching edges (0px) do not
const SHARED_PX = 1;

const round = (n) => Math.round(n * 100) / 100;

/**
 * The part of the card that is drawn: its rect clipped by its slot's rect, but only when the slot's overflow is not
 * `visible`. A slot that does not clip draws its card past it, and that counts; so does a toast with no slot.
 */
export function visibleRect(item, slot, overflow) {
    if (slot == null || overflow === "visible") return item;
    const left = Math.max(item.left, slot.left);
    const top = Math.max(item.top, slot.top);
    // nothing of the card inside the slot leaves an empty rect, not one turned inside out
    return {
        left,
        top,
        right: Math.max(left, Math.min(item.right, slot.right)),
        bottom: Math.max(top, Math.min(item.bottom, slot.bottom)),
    };
}

/** The pairs of toasts drawn in this frame whose visible rects share at least a pixel in both axes: [{ a, b, w, h }]. */
export function frameOverlaps(frame) {
    const drawn = (frame.toasts ?? [])
        .filter((t) => t.opacity > FADED)
        .map((t) => ({ title: t.title, r: visibleRect(t.item, t.slot, t.overflow) }));
    const out = [];
    for (let i = 0; i < drawn.length; i++) {
        for (let j = i + 1; j < drawn.length; j++) {
            const a = drawn[i].r;
            const b = drawn[j].r;
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (w >= SHARED_PX && h >= SHARED_PX) out.push({ a: drawn[i].title, b: drawn[j].title, w: round(w), h: round(h) });
        }
    }
    return out;
}

/**
 * The verdict on one swap's sampled frames: { ok, frames, overlaps, first, moving }.
 *   overlaps  the overlapping pairs summed over every frame
 *   first     the first of them, { frame (its index), t, a, b, w, h }, or null
 *   moving    the frames with a slot mid-way: taller than 0 and shorter than the tallest that toast's slot got in the
 *             sample (a leaving toast has no final height, so its own largest is the measure)
 * It fails with no frames, with any overlap, and, unless the page reduces motion, with no moving frame: a sample in
 * which nothing moved proves nothing about toasts that move.
 */
export function swapVerdict(frames, { reduce } = {}) {
    const tallest = new Map();
    for (const f of frames) {
        for (const t of f.toasts ?? []) {
            if (t.slot != null) tallest.set(t.title, Math.max(tallest.get(t.title) ?? 0, t.slot.bottom - t.slot.top));
        }
    }
    let overlaps = 0;
    let first = null;
    let moving = 0;
    frames.forEach((f, i) => {
        const found = frameOverlaps(f);
        overlaps += found.length;
        if (first == null && found.length > 0) first = { frame: i, t: f.t, ...found[0] };
        const midway = (f.toasts ?? []).some((t) => {
            if (t.slot == null) return false;
            const h = t.slot.bottom - t.slot.top;
            return h > 0 && h < tallest.get(t.title);
        });
        if (midway) moving++;
    });
    return { ok: frames.length > 0 && overlaps === 0 && (Boolean(reduce) || moving > 0), frames: frames.length, overlaps, first, moving };
}

/** The titles of a settled stack read top to bottom, by each toast's visible rect. */
export function readOrder(settled) {
    return settled
        .map((t, i) => ({ title: t.title, top: visibleRect(t.item, t.slot, t.overflow).top, i }))
        .sort((a, b) => a.top - b.top || a.i - b.i)
        .map((t) => t.title);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A swap's verdict as the one line a failed step shows: what broke first, or what the pass covered. */
export function verdictLine(v) {
    if (v.frames === 0) return "no frames sampled";
    if (v.first != null) {
        const { frame, t, a, b, w, h } = v.first;
        const at = t == null ? `frame ${frame}` : `frame ${frame} (${t} ms)`;
        return `${at}: "${a}" and "${b}" share ${w}x${h}px; ${plural(v.overlaps, "overlapping pair")} in ${plural(v.frames, "frame")}`;
    }
    if (!v.ok) return `no slot was mid-way in ${plural(v.frames, "frame")}: nothing moved`;
    return `${plural(v.frames, "frame")}, no overlap, ${v.moving} with a slot mid-way`;
}
