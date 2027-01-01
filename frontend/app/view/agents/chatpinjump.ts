// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Going to a pinned message from the list on the pinned prompt's band (chatpinlist.tsx), once the message is drawn: in
// Chat (chatconversation.tsx) and on the page of an agent on another machine (peerpane.tsx). Each first draws or reads back
// to the message its own way.

import { pushToast } from "@/app/cockpit/notificationstore";
import { pinScrollBy } from "./chatpins";
import { firstBlockRange, glideTo, paintQuoteSource } from "./chatquotejump";
import { PROMPT_JUMP_EVENT } from "./pinnedprompt";
import { layoutPerScreenPx } from "./transcriptplace";

/** How far below the pinned prompt's band what Chat jumps to sits (px): the column's own top padding. The band stays up over
 *  the turn before and would cover it. */
export const JUMP_MARGIN = 16;
// the band's height when it is not drawn yet (a conversation that mounts at the jump): a one-line card and its padding
const PINNED_BAND_EST = 48;

/** How far the pinned prompt's band reaches below the scroller's top (px): its own height less the scroller's top padding
 *  it covers (PinnedPromptBar's sticky row sits that padding above the top). */
export function pinnedBandReach(root: HTMLElement, scroller: HTMLElement): number {
    const band = root.querySelector<HTMLElement>(":scope > [data-pinned-prompt] > *");
    if (band == null) {
        return PINNED_BAND_EST;
    }
    return Math.max(0, band.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top);
}

/** Brings `el`, a message in `root`, under the band, its first block painted as a quote's source is. `reply`: it answers
 *  the prompt before it, which goes past the view's top so the band is its own (pinScrollBy). */
export function scrollToPinned(
    root: HTMLElement,
    scroller: HTMLElement,
    el: HTMLElement,
    { reply, smooth }: { reply: boolean; smooth: boolean }
) {
    root.dispatchEvent(new Event(PROMPT_JUMP_EVENT, { bubbles: true }));
    const box = scroller.getBoundingClientRect();
    const perPx = layoutPerScreenPx(scroller.offsetHeight, box.height);
    const topOf = (e: HTMLElement) => (e.getBoundingClientRect().top - box.top) * perPx;
    const prompt = reply
        ? [...root.querySelectorAll<HTMLElement>("[data-user-prompt]")]
              .filter((p) => (p.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
              .at(-1)
        : undefined;
    const by = pinScrollBy(
        topOf(el),
        prompt != null ? topOf(prompt) : null,
        pinnedBandReach(root, scroller) * perPx,
        JUMP_MARGIN
    );
    glideTo(scroller, scroller.scrollTop + by, smooth);
    const range = firstBlockRange(el);
    if (range != null) {
        paintQuoteSource(range, scroller);
    }
}

/** Says a pinned message is not in the conversation any more (its file was written again, a new session took its place). */
export function sayPinGone() {
    pushToast({ title: "Message not found", message: "It is no longer in this conversation.", level: "info" });
}
