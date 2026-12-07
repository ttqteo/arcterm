// Whether a toast's slot still clips: while it is shorter than what it holds (the card plus its mt-2). The 0.5px
// tolerance covers sub-pixel layout, so a slot at its full height never clips and the card's shadow is not cut off.
const CLIP_TOLERANCE_PX = 0.5;

export function slotClips(slotHeight: number, contentHeight: number): boolean {
    return contentHeight - slotHeight > CLIP_TOLERANCE_PX;
}
