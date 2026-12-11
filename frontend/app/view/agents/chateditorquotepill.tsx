// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The quote block of the chat message box (chateditor.tsx): a Reply's passage (`> ` lines, chatquote.ts) drawn where it
// stands in the text as a block the box's whole width: an accent bar on its left, the passage's first two lines, a "…" and
// "+N more" when it holds more lines than those, the whole passage on hover. So a question typed under each of three long
// quotes stays in view, next to the passage it asks about. Its text is the block as written, so the box's plain text, which
// is what the agent receives, never changes with how it is drawn.
// A Lexical inline node like the file pill, whose DOM is as wide as its line (`QUOTE_SLOT`, an inline-block, so the
// browser treats it as it treats a pill: a caret beside it, a selection across it): whatever follows it wraps to the line
// under it, and the `<br>` that follows ends its line. The second `<br>`, the blank line Reply leaves, would draw an empty
// line under the block, so the box's styles (chateditor.tsx `QUOTE_BREAKS`) leave it undrawn. Keyboard-selectable like the
// file pill: a click selects it, Backspace beside it selects it and the next one deletes the passage whole. ← or → into
// it, or a double-click, unfolds it into its `> ` lines to edit; it stays text then, until the box's text is next set from
// outside (quotespans.ts says why typed text never folds).
// The one or two breaks under the block belong to it (chateditornodes.ts `QUOTE_BREAKS_OWNED`), so a key under it acts as
// one beside it, in one press and not one per break nobody sees: Backspace at the start of the question under it selects
// it, ← there unfolds it, → from the selected block lands at the question's start, and deleting the block takes those
// breaks with it.

import { cn } from "@/util/util";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLexicalNodeSelection } from "@lexical/react/useLexicalNodeSelection";
import {
    $applyNodeReplacement,
    $createLineBreakNode,
    $createNodeSelection,
    $createTextNode,
    $getNodeByKey,
    $isTextNode,
    $setSelection,
    DecoratorNode,
    type LexicalNode,
    type NodeKey,
    type SerializedLexicalNode,
    type Spread,
} from "lexical";
import type { JSX } from "react";
import { quoteFace } from "./quotespans";

export type SerializedQuoteNode = Spread<{ text: string }, SerializedLexicalNode>;

// the hover shows the passage up to this many characters
const TITLE_MAX = 800;

/** the marker on the node's own element, which the box's styles (chateditor.tsx `QUOTE_BREAKS`) find the `<br>` after it by */
const QUOTE_SLOT_ATTR = "data-chat-quote-slot";

/** The node's own element: as wide as the line, so it stands alone on it; top-aligned, so the line is as tall as the block
 *  and its margin and not taller by what the text's baseline adds; and 4px clear of what follows (the board's gap between
 *  a passage and the question under it). The block drawn in it is the whole width of the box. */
const QUOTE_SLOT = "inline-block w-full align-top mb-1";

function quoteTitle(text: string): string {
    const plain = text
        .split("\n")
        .map((l) => l.replace(/^>\s?/, ""))
        .join("\n");
    return plain.length <= TITLE_MAX ? plain : plain.slice(0, TITLE_MAX) + "…";
}

function QuoteBlock({ nodeKey, text }: { nodeKey: NodeKey; text: string }) {
    const [editor] = useLexicalComposerContext();
    const [selected] = useLexicalNodeSelection(nodeKey);
    const { shown, more } = quoteFace(text);
    // a click selects the block alone, so Backspace or Delete takes the passage away whole
    const select = () => {
        editor.update(() => {
            const selection = $createNodeSelection();
            selection.add(nodeKey);
            $setSelection(selection);
        });
        editor.getRootElement()?.focus({ preventScroll: true });
    };
    const unfold = () => {
        editor.update(() => {
            const node = $getNodeByKey(nodeKey);
            if ($isQuoteNode(node)) {
                $unfoldQuote(node, true);
            }
        });
        editor.getRootElement()?.focus({ preventScroll: true });
    };
    return (
        // spans throughout: the element it draws into is a span in a paragraph. Selected is the ring of the file pill's
        // selected look, inset so the box's scroll edge does not clip it where the block meets it.
        <span
            data-chat-quote-pill=""
            data-selected={selected ? "true" : undefined}
            title={quoteTitle(text)}
            onClick={select}
            onDoubleClick={unfold}
            className={cn(
                "flex items-start gap-2.5 overflow-hidden rounded-[8px] py-1.5 pr-2.5",
                selected ? "bg-accent/12 ring-1 ring-accent ring-inset" : "bg-surface"
            )}
        >
            <span aria-hidden className="w-0.5 flex-none self-stretch rounded-full bg-accent" />
            {/* two lines at most (QUOTE_FACE_LINES): a long line wraps to the second, a line past it is cut. pre-line keeps
                the break between the two quote lines the box's pre-wrap would keep too, and squashes nothing more. With
                lines left out it ends on "…", so two whole short lines do not read as the whole passage */}
            <span className="line-clamp-2 min-w-0 flex-1 text-[12.5px] leading-[1.5] whitespace-pre-line text-secondary">
                {shown.join("\n") + (more > 0 ? " …" : "")}
            </span>
            {more > 0 ? (
                <span className="flex-none pt-px text-[11px] leading-[1.5] text-muted tabular-nums">+{more} more</span>
            ) : null}
        </span>
    );
}

export class QuoteNode extends DecoratorNode<JSX.Element> {
    __text: string;

    static getType(): string {
        return "chat-quote";
    }

    static clone(node: QuoteNode): QuoteNode {
        return new QuoteNode(node.__text, node.__key);
    }

    static importJSON(serialized: SerializedQuoteNode): QuoteNode {
        return $createQuoteNode(serialized.text);
    }

    constructor(text: string, key?: NodeKey) {
        super(key);
        this.__text = text;
    }

    exportJSON(): SerializedQuoteNode {
        return { ...super.exportJSON(), text: this.getText() };
    }

    createDOM(): HTMLElement {
        const dom = document.createElement("span");
        dom.setAttribute(QUOTE_SLOT_ATTR, "");
        dom.className = QUOTE_SLOT;
        return dom;
    }

    updateDOM(): boolean {
        return false;
    }

    /** the quote block as written: its `> ` lines, joined by line breaks */
    getText(): string {
        return this.getLatest().__text;
    }

    getTextContent(): string {
        return this.getText();
    }

    isInline(): boolean {
        return true;
    }

    isKeyboardSelectable(): boolean {
        return true;
    }

    decorate(): JSX.Element {
        return <QuoteBlock nodeKey={this.__key} text={this.__text} />;
    }
}

export function $createQuoteNode(text: string): QuoteNode {
    return $applyNodeReplacement(new QuoteNode(text));
}

export function $isQuoteNode(node: LexicalNode | null | undefined): node is QuoteNode {
    return node instanceof QuoteNode;
}

/** The block put back as its `> ` lines (text nodes with line breaks between them, as the box holds any text), the caret at
 *  their end (`atEnd`, coming from after it) or their start. Runs inside an editor update. */
export function $unfoldQuote(node: QuoteNode, atEnd: boolean): void {
    const parts: LexicalNode[] = [];
    node.getText()
        .split("\n")
        .forEach((piece, i) => {
            if (i > 0) {
                parts.push($createLineBreakNode());
            }
            if (piece !== "") {
                parts.push($createTextNode(piece));
            }
        });
    if (parts.length === 0) {
        node.remove();
        return;
    }
    let last = node.replace(parts[0]);
    for (const part of parts.slice(1)) {
        last = last.insertAfter(part) as LexicalNode;
    }
    const at = atEnd ? parts[parts.length - 1] : parts[0];
    if ($isTextNode(at)) {
        // a text node's select() with no offsets is its end
        if (atEnd) {
            at.select();
        } else {
            at.select(0, 0);
        }
    } else if (atEnd) {
        at.selectNext(0, 0);
    } else {
        at.selectPrevious();
    }
}
