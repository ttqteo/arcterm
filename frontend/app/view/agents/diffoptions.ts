// frontend/app/view/agents/diffoptions.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: the Diff pane's two view switches -> the options Monaco is handed. The switches live here
// rather than in the pane because the surface unmounts on a nav switch and the keybindings flip them
// from outside it, and the mapping lives here because it is the only part worth a test.

import { atom, type PrimitiveAtom } from "jotai";
import type * as MonacoTypes from "monaco-editor";

// below this the two editors are narrower than most lines in this repo, so the toggle is offered
// disabled rather than producing a view nobody can read
export const SPLIT_MIN_PX = 900;

// Below this the header's labelled buttons wrap: at 1600x950 with history open the pane is ~760px.
// Measured on the pane itself, like SPLIT_MIN_PX, because the window says nothing about the columns.
export const LABELLED_MIN_PX = 1100;

export function paneHeaderLayout(width: number): { split: boolean; labelled: boolean } {
    return { split: width >= SPLIT_MIN_PX, labelled: width >= LABELLED_MIN_PX };
}

export const splitViewAtom = atom<boolean>(false);

// Whether the pane is wide enough to draw split, written by the pane from paneHeaderLayout: Shift+D and the
// removed-lines hint read it from outside the pane. False until the pane measures itself.
export const splitAvailableAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;

// The unified view's hint on removed lines. Where the pane cannot draw split, naming Shift+D would send the reader to
// a key that does nothing, so it names what makes room instead: hiding the panel (Shift+B) or a wider window.
export function splitHintText(splitAvailable: boolean): string {
    return splitAvailable
        ? "Removed lines: switch to split (⇧D) to comment on them"
        : "Removed lines: hide the panel (⇧B) or widen the window to use split view and comment on them";
}

// A new file (empty original) is one hunk that every line belongs to, so neither its + markers nor its bands
// ([data-diff-new-file] in tailwindsetup.css) tell the reader anything.
export function isNewFile(original: string, modified: string): boolean {
    return original === "" && modified !== "";
}

// The unified view draws the old and the new line number in two gutter columns of this many characters each. Sized to
// the longer side's largest number plus one, so a 4-digit pair keeps a space between them instead of reading 14871487.
export function lineNumberChars(original: string, modified: string): number {
    const lines = Math.max(lineCount(original), lineCount(modified));
    return Math.max(3, String(lines).length + 1);
}

function lineCount(text: string): number {
    let n = 1;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) {
        n++;
    }
    return n;
}

// Monaco ignores leading and trailing whitespace by default, so a whitespace-only change draws as no
// change at all while the counts in the same header read +2 -2 — the pane contradicting the list it
// was opened from. Off by default so the two agree; on is the opt-in for reading through a reformat.
export const ignoreWsAtom = atom<boolean>(false);

// The file the pane shows, as an absolute path ("" when none), so Alt+Z can toggle its wrap from outside the pane.
// Wrap itself is codewrap.ts's per-file choice, shared with Code and the agent panel's File tab.
export const diffWrapPathAtom = atom<string>("");

// newFile (isNewFile) drops the per-line +/- markers; every other file keeps Monaco's default
export function paneOptions(
    split: boolean,
    ignoreWs: boolean,
    wrap: boolean,
    newFile = false
): MonacoTypes.editor.IDiffEditorOptions {
    return {
        ...(newFile ? { renderIndicators: false } : {}),
        readOnly: true,
        originalEditable: false,
        renderSideBySide: split,
        ignoreTrimWhitespace: ignoreWs,
        wordWrap: wrap ? "on" : "off",
        hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 3, revealLineCount: 20 },
        scrollBeyondLastLine: false,
        minimap: { enabled: false },
        // the comment layer's + is a glyph-margin widget (diffcommentlayer.ts)
        glyphMargin: true,
        fontSize: 12.5,
        fontFamily: "var(--font-mono)",
        // monaco defaults this off, which hides the joined glyphs JetBrains Mono and Fira Code draw (Hack has none)
        fontLigatures: true,
        smoothScrolling: true,
        scrollbar: { useShadows: false, verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
    };
}

export type OptionId = "split" | "whitespace" | "wrap" | "editor" | "code";

export interface OptionItem {
    id: OptionId;
    label: string;
    // a switch (aria-checked) or an action (undefined)
    checked?: boolean;
    disabled?: boolean;
    // why a disabled item is, as its tooltip
    reason?: string;
    // the binding that does the same thing, as a chord string for formatChordString
    chord?: string;
}

export interface OptionsState {
    split: boolean;
    // the pane is wide enough for two editors (paneHeaderLayout)
    splitAllowed: boolean;
    ignoreWs: boolean;
    wrap: boolean;
    // a file is open in File mode (Review has no single file to wrap)
    wrapAllowed: boolean;
    // the file exists in the working tree
    editorAllowed: boolean;
    // a repository is resolved
    codeAllowed: boolean;
}

// The header's `⋯` menu: what the old header spread over four labelled buttons. Always the same five items, in the same
// order, so a disabled one says why instead of vanishing and the menu never changes shape under the pointer.
export function optionItems(s: OptionsState): OptionItem[] {
    return [
        {
            id: "split",
            label: "Side by side",
            checked: s.split && s.splitAllowed,
            disabled: !s.splitAllowed,
            reason: s.splitAllowed ? undefined : "The pane is too narrow for two editors",
            chord: "Shift:d",
        },
        { id: "whitespace", label: "Hide whitespace changes", checked: s.ignoreWs, chord: "Shift:w" },
        {
            id: "wrap",
            label: "Wrap long lines",
            checked: s.wrap,
            disabled: !s.wrapAllowed,
            reason: s.wrapAllowed ? undefined : "Open a file to wrap its lines",
            chord: "Alt:z",
        },
        {
            id: "editor",
            label: "Open in editor",
            disabled: !s.editorAllowed,
            reason: s.editorAllowed ? undefined : "Only a file in the working tree can be opened",
        },
        {
            id: "code",
            label: "Open in Code",
            disabled: !s.codeAllowed,
            reason: s.codeAllowed ? undefined : "No repository is open",
        },
    ];
}
