// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The note editor both note places share: the rail's Note panel (notepanel.tsx) and the right pane of Search's Notes
// (command-palette.tsx). One box, its first line the title (palette-notes.ts parseNoteText), saved as it is typed
// (noteautosave.ts): after a pause, on Done (Mod+Enter) and on Esc, which leave only once the write landed, and on
// unmount, whose failure goes to onLost since nothing is left on screen to show it. Keyed by its caller per note:
// a new key is a new note's saver.

import { formatChordString } from "@/util/keysym";
import { isMacOS } from "@/util/platformutil";
import { cn } from "@/util/util";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { NoteAutosaver, type NoteSaveIO, type NoteSaveState } from "./noteautosave";

// typing pauses this long before a write
export const NOTE_AUTOSAVE_MS = 600;

export interface NoteTextEditorProps {
    io: NoteSaveIO;
    noteId: string | null; // null: a new note
    initialText: string;
    // Esc (done=false) or Mod+Enter (done=true), once the text is written; the note's id, null when nothing was
    onLeave: (id: string | null, done: boolean) => void;
    // the box left (unmounted) with a write that failed: the text it held and the error
    onLost?: (text: string, id: string | null, error: unknown) => void;
    onSaved?: (id: string) => void;
    placeholder?: string;
    hints?: string; // the status line's right side
    textRef?: RefObject<HTMLTextAreaElement>;
    className?: string;
    boxClassName?: string;
}

export function NoteTextEditor(props: NoteTextEditorProps) {
    const { io, noteId, initialText, placeholder, hints, className, boxClassName } = props;
    const [text, setText] = useState(initialText);
    const [state, setState] = useState<NoteSaveState>({ saving: false, error: null });
    const ownRef = useRef<HTMLTextAreaElement>(null);
    const boxRef = props.textRef ?? ownRef;
    const latest = useRef({ text, props });
    latest.current = { text, props };
    const saverRef = useRef<NoteAutosaver | null>(null);
    if (saverRef.current == null) {
        saverRef.current = new NoteAutosaver(io, noteId, initialText, (s) => {
            setState(s);
            const id = saverRef.current?.id;
            if (!s.saving && s.error == null && id != null) {
                latest.current.props.onSaved?.(id);
            }
        });
    }
    const saver = saverRef.current;

    // a pause in typing writes
    useEffect(() => {
        saver.edit(text);
        if (!saver.pending()) {
            return;
        }
        const t = setTimeout(() => void saver.flush(), NOTE_AUTOSAVE_MS);
        return () => clearTimeout(t);
    }, [text, saver]);

    // the caret at the end, as the box opens
    useEffect(() => {
        const box = boxRef.current;
        if (box != null) {
            box.focus({ preventScroll: true });
            box.setSelectionRange(box.value.length, box.value.length);
        }
    }, []);

    // leaving writes what the pause had not
    useEffect(
        () => () => {
            if (!saver.pending()) {
                return;
            }
            const left = latest.current;
            void saver.flush().then((err) => {
                if (err != null) {
                    left.props.onLost?.(left.text, saver.id, err);
                }
            });
        },
        [saver]
    );

    const leave = (done: boolean) => {
        void saver.flush().then((err) => {
            if (err == null) {
                latest.current.props.onLeave(saver.id, done);
            }
        });
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Escape") {
            // React's handler stops it before ModalShell's window listener, which would close the whole palette
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) {
                leave(false);
            }
        } else if (e.key === "Enter" && (e.ctrlKey || (isMacOS() && e.metaKey))) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) {
                leave(true);
            }
        }
    };

    // the box's text, so the status below reads it before the effect runs (idempotent)
    saver.edit(text);
    const pending = saver.pending();
    let status: ReactNode;
    if (state.error != null) {
        status = (
            <span role="alert" className="truncate text-error-soft">
                Not saved: {state.error}
            </span>
        );
    } else if (state.saving || pending) {
        status = <span className="text-muted">{state.saving ? "Saving…" : "Editing"}</span>;
    } else if (saver.saved()) {
        status = (
            <span className="flex items-center gap-1 text-muted">
                <Check size={12} strokeWidth={2.2} className="text-success" />
                Saved
            </span>
        );
    } else {
        status = <span className="text-muted">The first line is the title</span>;
    }
    return (
        <div data-note-editor className={cn("flex min-h-0 flex-col", className)}>
            <textarea
                ref={boxRef}
                data-note-body
                aria-label="Note, its first line the title"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder ?? "Title on the first line, then the note…"}
                spellCheck={false}
                className={cn(
                    "min-h-0 w-full resize-none bg-transparent text-[13px] leading-[1.6] text-primary caret-primary outline-none placeholder:text-muted",
                    boxClassName
                )}
            />
            <div
                data-note-status={statusWord(state, pending, saver.saved())}
                className="flex shrink-0 items-center gap-3 pt-1.5 text-[11px]"
            >
                <span className="min-w-0 flex-1 truncate">{status}</span>
                {hints ? <span className="shrink-0 font-mono text-[10.5px] text-muted">{hints}</span> : null}
            </div>
        </div>
    );
}

function statusWord(state: NoteSaveState, pending: boolean, saved: boolean): string {
    if (state.error != null) {
        return "error";
    }
    if (state.saving || pending) {
        return state.saving ? "saving" : "editing";
    }
    return saved ? "saved" : "empty";
}

// the status line's keys, in the platform's names
export function noteEditorHints(escWord: string): string {
    return `${formatChordString("Mod:Enter")} done · ${formatChordString("Escape")} ${escWord}`;
}
