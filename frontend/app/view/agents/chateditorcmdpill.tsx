// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The badge of a slash command or skill at the start of the chat message box (chateditor.tsx): `/name` once a space follows
// it and the session knows the name (the `/` menu's list), so a command picked with Tab or typed out reads as the command
// it is, not loose text. A Lexical node beside the file pill's and the reference badge's: its text is `/name`, so the box's
// plain text, which is what the agent receives, never changes with how it is drawn. Inline and keyboard-selectable like
// them: a click selects it, Backspace beside it selects it, the next one deletes it whole. Nothing animates.

import { cn } from "@/util/util";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLexicalNodeSelection } from "@lexical/react/useLexicalNodeSelection";
import {
    $applyNodeReplacement,
    $createNodeSelection,
    $setSelection,
    DecoratorNode,
    type LexicalNode,
    type NodeKey,
    type SerializedLexicalNode,
    type Spread,
} from "lexical";
import { SquareSlash } from "lucide-react";
import type { JSX } from "react";
import { commandText } from "./chateditormodel";

export type SerializedCommandNode = Spread<{ name: string }, SerializedLexicalNode>;

function CommandPill({ nodeKey, name }: { nodeKey: NodeKey; name: string }) {
    const [editor] = useLexicalComposerContext();
    const [selected] = useLexicalNodeSelection(nodeKey);
    // a click selects the badge alone, so Backspace or Delete takes it away whole
    const select = () => {
        editor.update(() => {
            const selection = $createNodeSelection();
            selection.add(nodeKey);
            $setSelection(selection);
        });
        editor.getRootElement()?.focus({ preventScroll: true });
    };
    return (
        <span
            onClick={select}
            data-chat-command={name}
            data-command-selected={selected ? "true" : "false"}
            title={commandText(name)}
            className={cn(
                "relative -top-[1.5px] mx-px inline-flex h-5 max-w-[260px] items-center gap-1 rounded-[6px] border px-1.5 align-middle text-[12.5px] font-medium leading-none text-accent",
                selected ? "border-accent bg-accent/12" : "border-accent/30 bg-accent/8"
            )}
        >
            <SquareSlash size={12} strokeWidth={2} aria-hidden className="shrink-0" />
            <span className="min-w-0 truncate">{name}</span>
        </span>
    );
}

export class CommandNode extends DecoratorNode<JSX.Element> {
    __name: string;

    static getType(): string {
        return "slash-command";
    }

    static clone(node: CommandNode): CommandNode {
        return new CommandNode(node.__name, node.__key);
    }

    static importJSON(serialized: SerializedCommandNode): CommandNode {
        return $createCommandNode(serialized.name);
    }

    constructor(name: string, key?: NodeKey) {
        super(key);
        this.__name = name;
    }

    exportJSON(): SerializedCommandNode {
        return { ...super.exportJSON(), name: this.getName() };
    }

    createDOM(): HTMLElement {
        return document.createElement("span");
    }

    updateDOM(): boolean {
        return false;
    }

    /** the command's name, without the slash */
    getName(): string {
        return this.getLatest().__name;
    }

    /** `/name`: how the command is written in the box's text */
    getTextContent(): string {
        return commandText(this.getName());
    }

    isInline(): boolean {
        return true;
    }

    isKeyboardSelectable(): boolean {
        return true;
    }

    decorate(): JSX.Element {
        return <CommandPill nodeKey={this.__key} name={this.__name} />;
    }
}

export function $createCommandNode(name: string): CommandNode {
    return $applyNodeReplacement(new CommandNode(name));
}

export function $isCommandNode(node: LexicalNode | null | undefined): node is CommandNode {
    return node instanceof CommandNode;
}
