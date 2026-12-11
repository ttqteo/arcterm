// A row of the agent rail's head that scrolls sideways when the panel is too narrow for it (the tabs, the counts): its
// scrollbar is hidden, so a fade on the edge that hides some says there is more, and the mouse wheel moves it.

export type SideFade = { left: boolean; right: boolean };

const FADE_PX = 14;

/** Which edges of a row hide part of it, from its scroll position and sizes. A pixel of rounding is not overflow. */
export function sideFade(scrollLeft: number, clientWidth: number, scrollWidth: number): SideFade {
    return { left: scrollLeft > 0, right: scrollLeft + clientWidth < scrollWidth - 1 };
}

/** The mask that fades the hiding edges, or undefined when the row shows whole. */
export function sideFadeMask(fade: SideFade): string | undefined {
    if (!fade.left && !fade.right) {
        return undefined;
    }
    const from = fade.left ? `transparent, black ${FADE_PX}px` : "black";
    const to = fade.right ? `black calc(100% - ${FADE_PX}px), transparent` : "black";
    return `linear-gradient(to right, ${from}, ${to})`;
}

/** How far a vertical wheel notch moves a row that overflows, or null to leave the wheel alone (a row that fits, or a
 *  sideways scroll the row takes on its own). */
export function sideWheel(deltaX: number, deltaY: number, clientWidth: number, scrollWidth: number): number | null {
    if (scrollWidth <= clientWidth || deltaX !== 0 || deltaY === 0) {
        return null;
    }
    return deltaY;
}
