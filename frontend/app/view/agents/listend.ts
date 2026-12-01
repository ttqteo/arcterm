// The pixel distance from a list's end at which it loads its next page.
export const LIST_END_PX = 120;

// True when the list is within LIST_END_PX of its end. A list with no scrollbar (its content fits) is always at its
// end, which is how a short list keeps loading older pages: it never gets a scroll event to ask for them.
export function nearListEnd(el: { scrollHeight: number; scrollTop: number; clientHeight: number }): boolean {
    return el.scrollHeight - el.scrollTop - el.clientHeight < LIST_END_PX;
}

// A long list drawn a slice at a time: the first DRAW_STEP items, DRAW_STEP more each time its scroll nears the end.
// Library's All activity drew every event of every loaded session at once (~7,000 elements, 1.2 s from the nav click to
// a settled page in the dev app, 2026-12-01) though a screen shows a dozen.
export const DRAW_STEP = 60;

/** How many items to draw next: one step more, never past the list. */
export function drawMore(drawn: number, total: number, step = DRAW_STEP): number {
    return Math.min(total, Math.max(drawn, 0) + step);
}
