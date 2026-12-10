// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study rail's Translate card (canvas chat-word-meaning): Quick translate kept in sight under the Today / Notebook
// strip, so a word met in Chat is looked up without opening the rail's panel. It is a second view of the panel's state
// (translatestore.ts): the same text, answer, pair and Add to notebook, so a word typed here is in the panel too and the
// other way round, and its lookups count toward the same per-word counts (a word looked up AUTO_ADD_AT times goes into
// the notebook by itself). Kept small: no language pickers, no history and no paste suggestion; the panel
// (Mod+Shift+D) has those.

import { lookedUpLine, lookupsOf } from "@/app/view/agents/translatelookups";
import { langName, notebookAddFor, wordDetails } from "@/app/view/agents/translatemodel";
import { AddToNotebook } from "@/app/view/agents/translatepanel";
import {
    clearTranslate,
    setTranslateText,
    translateAddAtom,
    translateErrorAtom,
    translateLookupAtom,
    translateLookupsAtom,
    translatePairAtom,
    translateResultAtom,
    translateTextAtom,
} from "@/app/view/agents/translatestore";
import { useAtomValue } from "jotai";
import { CircleAlert, Languages, X } from "lucide-react";
import { useRef } from "react";

export function StudyTranslateCard() {
    const pair = useAtomValue(translatePairAtom);
    const text = useAtomValue(translateTextAtom);
    const result = useAtomValue(translateResultAtom);
    const error = useAtomValue(translateErrorAtom);
    const lookup = useAtomValue(translateLookupAtom);
    const add = notebookAddFor(useAtomValue(translateAddAtom), lookup);
    const counts = useAtomValue(translateLookupsAtom);
    const inputRef = useRef<HTMLInputElement>(null);
    const translation = text.trim() !== "" ? (result?.translation ?? "") : "";
    // the word itself leads wordDetails' row; the card shows the word in its box already
    const details = (wordDetails(text, result) ?? []).slice(1);
    const looked = lookup != null ? lookedUpLine(lookupsOf(counts, lookup.word)) : null;
    const meta = looked != null ? [...details, looked] : details;
    return (
        // data-owns-keys: a letter typed in the box is the card's, not a surface's key
        <div
            data-study-translate-card
            data-owns-keys
            className="flex flex-col gap-2 rounded-[8px] border border-edge-mid bg-surface-raised p-[10px]"
        >
            <div className="flex items-center gap-1.5 text-[12px] text-muted">
                <Languages size={13} strokeWidth={1.8} aria-hidden className="flex-none" />
                <span className="flex-1">Translate</span>
                <span data-study-translate-pair className="min-w-0 truncate">
                    {langName(pair.source)} → {langName(pair.target)}
                </span>
            </div>
            <div className="relative">
                <input
                    ref={inputRef}
                    data-study-translate-input
                    type="text"
                    aria-label="Word or phrase to translate"
                    spellCheck={false}
                    autoComplete="off"
                    value={text}
                    placeholder="A word or phrase"
                    onChange={(e) => setTranslateText(e.target.value)}
                    className="h-[32px] w-full rounded-[7px] border border-edge-mid bg-background pl-2.5 pr-8 text-[13.5px] text-primary caret-primary outline-none placeholder:text-muted focus:border-edge-strong"
                />
                {text !== "" ? (
                    <button
                        type="button"
                        data-study-translate-clear
                        aria-label="Clear"
                        title="Clear"
                        onClick={() => {
                            clearTranslate();
                            inputRef.current?.focus({ preventScroll: true });
                        }}
                        className="absolute right-1 top-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-muted hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                        <X size={13} strokeWidth={1.8} />
                    </button>
                ) : null}
            </div>
            {error != null ? (
                <div
                    role="status"
                    data-study-translate-error
                    className="flex items-start gap-2 px-0.5 text-[12px] leading-[17px] text-error-soft"
                >
                    <CircleAlert size={13} strokeWidth={2} className="mt-[2px] flex-none text-error" />
                    <span>{error}</span>
                </div>
            ) : translation !== "" ? (
                <div className="flex flex-col gap-1.5">
                    <div
                        data-study-translate-output
                        aria-live="polite"
                        className="whitespace-pre-wrap break-words text-[14px] leading-[20px] text-ink-hi"
                    >
                        {translation}
                    </div>
                    {meta.length > 0 ? (
                        <div
                            data-study-translate-meta
                            className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted"
                        >
                            {meta.map((d, i) => (
                                <span key={i} className="flex items-center gap-x-1.5">
                                    {i > 0 ? <span aria-hidden="true">·</span> : null}
                                    <span>{d}</span>
                                </span>
                            ))}
                        </div>
                    ) : null}
                    {lookup != null ? <AddToNotebook add={add} /> : null}
                </div>
            ) : null}
        </div>
    );
}
