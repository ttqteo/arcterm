// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The rail's Note panel: a note box over the content area's left edge, beside the rail, in Translate's corner and frame
// (translatepanel.tsx). The box is saved as it is typed (notetexteditor.tsx); under it the latest notes, a click opening
// one in the box. Esc, Mod+Enter, the rail's Note button, Mod+Shift+N and a click outside close it, saving first. A
// close whose write failed keeps the text for the next open (quicknote.ts noteRescueAtom).

import { NoteTextEditor, noteEditorHints } from "@/app/cockpit/notetexteditor";
import { pushToast } from "@/app/cockpit/notificationstore";
import { noteText } from "@/app/cockpit/palette-notes";
import { loadPaletteNotes, noteSaveIO, paletteNotesAtom } from "@/app/cockpit/palette-notesstore";
import { closeNote, noteOpenAtom, noteRescueAtom, openNotesList } from "@/app/cockpit/quicknote";
import { leftPanelIn } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowUpRight, Plus } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { AgentsViewModel } from "./agents";

// the latest notes listed under the box
export const NOTE_PANEL_RECENT = 6;

interface Editing {
    key: number;
    id: string | null;
    text: string;
}

const ICON_BTN =
    "flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11.5px] text-muted hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function NotePanelBody({ model }: { model: AgentsViewModel }) {
    const notes = useAtomValue(paletteNotesAtom);
    const seq = useRef(0);
    const [editing, setEditing] = useState<Editing>(() => {
        const rescue = globalStore.get(noteRescueAtom);
        globalStore.set(noteRescueAtom, null);
        return { key: 0, id: rescue?.id ?? null, text: rescue?.text ?? "" };
    });
    // the id a new note got from its first write, so the list marks it
    const [savedId, setSavedId] = useState<string | null>(editing.id);
    useEffect(() => {
        void loadPaletteNotes().catch((err) => console.warn("note panel: loading notes failed", err));
    }, []);
    const open = (id: string | null, text: string) => {
        seq.current += 1;
        setEditing({ key: seq.current, id, text });
        setSavedId(id);
    };
    const current = editing.id ?? savedId;
    const recent = (notes ?? []).slice(0, NOTE_PANEL_RECENT);
    return (
        <div data-note-panel-body data-owns-keys className="flex min-h-0 flex-col gap-2 p-3">
            <div className="flex flex-none items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-secondary">
                    {current == null ? "New note" : "Note"}
                </span>
                {current != null ? (
                    <button
                        type="button"
                        data-note-panel-new
                        title="Start a new note"
                        onClick={() => open(null, "")}
                        className={ICON_BTN}
                    >
                        <Plus size={13} strokeWidth={2} />
                        New
                    </button>
                ) : null}
                <button
                    type="button"
                    data-note-panel-all
                    title="All notes, in Search"
                    onClick={() => {
                        closeNote();
                        openNotesList(model);
                    }}
                    className={ICON_BTN}
                >
                    All notes
                    <ArrowUpRight size={13} strokeWidth={2} />
                </button>
            </div>
            <NoteTextEditor
                key={editing.key}
                io={noteSaveIO}
                noteId={editing.id}
                initialText={editing.text}
                hints={noteEditorHints("close")}
                onLeave={() => closeNote()}
                onSaved={setSavedId}
                onLost={(text, id, error) => {
                    globalStore.set(noteRescueAtom, { id, text });
                    pushToast({
                        title: "Note not saved",
                        message: `${error instanceof Error ? error.message : String(error)}. It is back in the Note panel.`,
                        level: "error",
                    });
                }}
                boxClassName="field-sizing-content max-h-[260px] min-h-[120px] rounded-[8px] border border-edge-mid px-3 py-2 focus:border-edge-strong"
            />
            {recent.length > 0 ? (
                <div data-note-panel-recent className="flex min-h-0 flex-col gap-0.5 pt-1">
                    <span className="px-1 pb-0.5 text-[11px] font-medium text-muted">Recent</span>
                    {recent.map((n) => (
                        <button
                            key={n.id}
                            type="button"
                            data-note-panel-row={n.id}
                            aria-current={n.id === current || undefined}
                            onClick={() => open(n.id, noteText(n))}
                            className={cn(
                                "flex w-full min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-[7px] border-0 bg-transparent px-2 py-1.5 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                                n.id === current && "bg-surface-selected"
                            )}
                        >
                            <span className="w-full truncate text-[13px] leading-[18px] text-primary">{n.title}</span>
                            {n.body ? (
                                <span className="w-full truncate text-[12px] leading-[16px] text-muted">{n.body}</span>
                            ) : null}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

function NoteFrame({ model }: { model: AgentsViewModel }) {
    const frameRef = useRef<HTMLDivElement>(null);
    // whatever had the keyboard when the panel opened (a terminal, from the chord) gets it back on close
    const [opener] = useState(() => document.activeElement as HTMLElement | null);
    useEffect(() => {
        // the rail's Note button toggles the panel itself: closing here first would have its click open it again
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Element | null;
            if (target == null || frameRef.current?.contains(target) || target.closest("[data-nav-note]")) {
                return;
            }
            closeNote();
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            requestAnimationFrame(() => {
                const active = document.activeElement;
                if ((active == null || active === document.body) && opener?.isConnected && opener !== document.body) {
                    opener.focus({ preventScroll: true });
                }
            });
        };
    }, [opener]);
    return (
        <motion.div
            ref={frameRef}
            data-note-panel
            variants={leftPanelIn}
            initial="initial"
            animate="animate"
            className="absolute bottom-3 left-3 z-40 flex max-h-[calc(100%-24px)] w-[340px] max-w-[calc(100%-24px)] flex-col overflow-y-auto rounded-lg border border-edge-mid bg-surface shadow-popover"
        >
            <NotePanelBody model={model} />
        </motion.div>
    );
}

/** The rail's Note panel, while it is open. */
export function NoteRailPanel({ model }: { model: AgentsViewModel }) {
    const open = useAtomValue(noteOpenAtom);
    return open ? <NoteFrame model={model} /> : null;
}
