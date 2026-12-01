// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Saving a note as it is typed: the editor hands each edit here and flushes after a pause, on Done and on leaving.
// Saves run one at a time, each writing the text as it then is, so a burst of edits during a save makes one more
// write, never two adds. The first write of a new note adds it and keeps its id; every later one updates that id.
// Pure apart from the io it is given; notetexteditor.tsx drives it.

import { parseNoteText, type NoteFields } from "./palette-notes";

export interface NoteSaveIO {
    add(fields: NoteFields): Promise<string>;
    update(id: string, fields: NoteFields): Promise<void>;
}

export interface NoteSaveState {
    saving: boolean;
    error: string | null; // the last write's failure, until a write succeeds
}

const keyOf = (f: NoteFields | null): string | null => (f == null ? null : `${f.title}\n\u0000${f.body}`);

function messageOf(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

export class NoteAutosaver {
    private latest: string;
    private savedKey: string | null;
    private chain: Promise<unknown> = Promise.resolve();
    private state: NoteSaveState = { saving: false, error: null };

    constructor(
        private readonly io: NoteSaveIO,
        public id: string | null, // null until a new note's first write lands
        text: string,
        private readonly onState: (s: NoteSaveState) => void = () => {}
    ) {
        this.latest = text;
        // a note opened for editing starts as saved; a new one has nothing saved yet
        this.savedKey = id == null ? null : keyOf(parseNoteText(text));
    }

    edit(text: string): void {
        this.latest = text;
    }

    /** Whether the text holds something not yet written. A blank box never does: it saves nothing. */
    pending(): boolean {
        const key = keyOf(parseNoteText(this.latest));
        return key != null && key !== this.savedKey;
    }

    /** Whether anything was ever written, or the note already existed. */
    saved(): boolean {
        return this.savedKey != null;
    }

    /** Writes the latest text if it changed, after any write already running. Resolves to the error, or null. */
    flush(): Promise<unknown> {
        const run = this.chain.then(() => this.saveOnce());
        this.chain = run;
        return run;
    }

    private set(s: Partial<NoteSaveState>): void {
        this.state = { ...this.state, ...s };
        this.onState(this.state);
    }

    private async saveOnce(): Promise<unknown> {
        const fields = parseNoteText(this.latest);
        const key = keyOf(fields);
        if (fields == null || key === this.savedKey) {
            return null;
        }
        this.set({ saving: true });
        try {
            if (this.id == null) {
                this.id = await this.io.add(fields);
            } else {
                await this.io.update(this.id, fields);
            }
            this.savedKey = key;
            this.set({ saving: false, error: null });
            return null;
        } catch (e) {
            this.set({ saving: false, error: messageOf(e) });
            return e ?? new Error("save failed");
        }
    }
}
