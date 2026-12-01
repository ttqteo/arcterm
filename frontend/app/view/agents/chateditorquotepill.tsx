// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The quote pill of the chat message box (chateditor.tsx): a Reply's passage (`> ` lines, chatquote.ts) drawn as one line
// where it stands in the text: a quote mark, the passage's first words, how many lines it has, the whole passage on hover.
// So a question typed under each of three long quotes stays in view, next to the passage it asks about. Its text is the
// block as written, so the box's plain text, which is what the agent receives, never changes with how it is drawn.
// Inline and keyboard-selectable like the file pill: a click selects it, Backspace beside it selects it and the next one
// deletes the passage whole. ← or → into it, or a double-click, unfolds it into its `> ` lines to edit; it stays text
// then, until the box's text is next set from outside (quotespans.ts says why typed text never folds).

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
import { Quote } from "lucide-react";
import type { JSX } from "react";
import { quoteFace } from "./quotespans";

export type SerializedQuoteNode = Spread<{ text: string }, SerializedLexicalNode>;

// the hover shows the passage up to this many characters
const TITLE_MAX = 800;

function quoteTitle(text: string): string {
    const plain = text
        .split("\n")
        .map((l) => l.replace(/^>\s?/, ""))
        .join("\n");
    return plain.length <= TITLE_MAX ? plain : plain.slice(0, TITLE_MAX) + "…";
}

function QuotePill({ nodeKey, text }: { nodeKey: NodeKey; text: string }) {
    const [editor] = useLexicalComposerContext();
    const [selected] = useLexicalNodeSelection(nodeKey);
    const { first, lines } = quoteFace(text);
    // a click selects the pill alone, so Backspace or Delete takes the passage away whole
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
        // lifted onto the line's centre as the file pill is (chateditorpill.tsx)
        <span
            data-chat-quote-pill=""
            data-selected={selected ? "true" : undefined}
            title={quoteTitle(text)}
            onClick={select}
            onDoubleClick={unfold}
            className={cn(
                "relative -top-[1.5px] mx-px inline-flex h-5 max-w-[min(420px,100%)] items-center gap-1.5 rounded-[6px] border border-l-2 pr-1.5 pl-1.5 align-middle text-[12.5px] leading-none",
                selected ? "border-accent bg-accent/12" : "border-edge-mid border-l-accent bg-surface"
            )}
        >
            <Quote size={11} aria-hidden className="flex-none text-accent" />
            <span className="truncate text-secondary">{first}</span>
            {lines > 1 ? <span className="flex-none text-[11px] text-muted tabular-nums">{lines} lines</span> : null}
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
        return document.createElement("span");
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
        return <QuotePill nodeKey={this.__key} text={this.__text} />;
    }
}

export function $createQuoteNode(text: string): QuoteNode {
    return $applyNodeReplacement(new QuoteNode(text));
}

export function $isQuoteNode(node: LexicalNode | null | undefined): node is QuoteNode {
    return node instanceof QuoteNode;
}

/** The pill put back as its `> ` lines (text nodes with line breaks between them, as the box holds any text), the caret at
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
