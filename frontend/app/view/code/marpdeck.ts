// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: whether a markdown file is a Marp slide deck, which previews as its slides (deckframe.tsx) and not as a
// document. Marp's own rule, the one its VS Code extension follows: `marp: true` at the top level of the frontmatter.
// Read off the lines, not through splitFrontmatter, which gives up on YAML it cannot show as a card (a list). Drawing
// the slides is marprender.ts, a large package loaded only when a deck opens; this file must not import it.

import { isMarkdownPath } from "./codeclassify";

const BLOCK = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m;
const MARP_ON = /^marp:[ \t]+true[ \t]*(?:#.*)?\r?$/m;

export function isMarpDeck(text: string): boolean {
    if (!text.startsWith("---")) {
        return false;
    }
    const block = BLOCK.exec(text);
    return block != null && block.index === 0 && MARP_ON.test(block[1]);
}

export function isMarpDoc(path: string, text: string): boolean {
    return isMarkdownPath(path) && isMarpDeck(text);
}

// the messages pkg/htmlserve's deckScript takes and sends
export const DECK_FEED = "arc-deck";
const DECK_LINK = "arc-deck-link";

// the web or mail address of a link clicked in a slide, or null for any other message or address (a file beside the
// deck has nowhere to open from a slide)
export function deckLink(data: unknown): string | null {
    if (typeof data !== "object" || data == null) {
        return null;
    }
    const { type, href } = data as { type?: unknown; href?: unknown };
    return type === DECK_LINK && typeof href === "string" && /^(?:https?|mailto):/i.test(href) ? href : null;
}
