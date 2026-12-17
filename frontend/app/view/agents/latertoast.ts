// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The toasts of Save for later and what its Move to… does, shared by the two places that save: Chat's right-click menu
// (a passage, chatquotemenu.tsx) and a saved design (the Handoff card, the Approve card; saveddesignstore.ts). The toast
// says where it went and offers a button or two: Open (a passage) or Undo (a design) first, then Move to…, which asks the
// shared picker (laterpickerstore.ts) for another initiative and moves the chunk there. The toasts are built by pure
// functions; the pushes read and write.

import { pushToast, type ToastAction, type ToastNotification } from "@/app/cockpit/notificationstore";
import { openAddress } from "@/app/view/jarvis/openref";
import { fireAndForget } from "@/util/util";
import type { AgentsViewModel } from "./agents";
import { passageFirstLine } from "./chatsaveselection";
import { pickInitiative } from "./laterpickerstore";
import { LaterSaveError, moveLaterChunk } from "./savelater";

// the longest initiative title a toast spells out: a long one would stand the toast tall
export const TOAST_TITLE_MAX = 60;

type ToastInput = Omit<ToastNotification, "id">;

/** What a "Saved for later" toast says and offers. `text` is the passage or the design's title the chunk holds: its first
 *  line is the toast's second line, and names the chunk on the toast of a move. `label` is the label the chunk took in the
 *  initiative (Move to… moves it by that label). `undo`, when given, is the first button and replaces Open: a saved design
 *  has its own row to open it from. */
export interface LaterSaved {
    initiative: { oref: string; title: string };
    label: string;
    text: string;
    project: string;
    model?: AgentsViewModel;
    undo?: () => void;
}

/** Pure: the toast of a save. Its first button is Undo, else Open (when there is a `model` to open it in), else Move to…
 *  alone; Move to… is the second beside the first. `move` is what Move to… runs, given the point it was pressed at. */
export function savedToast(i: LaterSaved, move: ToastAction["run"]): ToastInput {
    const moveAction: ToastAction = { label: "Move to…", run: move };
    const first: ToastAction | undefined =
        i.undo != null
            ? { label: "Undo", run: i.undo }
            : i.model != null
              ? { label: "Open", run: () => openInitiative(i.model!, i.initiative.oref) }
              : undefined;
    return {
        // a long initiative title would stand the toast tall
        title: `Saved for later in ${passageFirstLine(i.initiative.title, TOAST_TITLE_MAX)}`,
        message: passageFirstLine(i.text),
        level: "info",
        check: true,
        // the choices need a moment more than a plain confirmation
        ttlMs: 8000,
        action: first ?? moveAction,
        ...(first != null ? { alt: moveAction } : {}),
    };
}

/** Pure: the toast of a move: where the chunk went, named by its first line, with Open when there is a way to open it. */
export function movedToast(i: { title: string; text: string; open?: () => void }): ToastInput {
    return {
        title: `Moved to ${passageFirstLine(i.title, TOAST_TITLE_MAX)}`,
        message: passageFirstLine(i.text),
        level: "info",
        check: true,
        ...(i.open != null ? { action: { label: "Open", run: i.open } } : {}),
    };
}

/** Pure: the toast of a failure: `Couldn't <what>` over the error's message. */
export function failedToast(what: string, e: unknown): ToastInput {
    return { title: `Couldn't ${what}`, message: e instanceof Error ? e.message : String(e), level: "error" };
}

export function pushFailed(what: string, e: unknown): void {
    pushToast(failedToast(what, e));
}

/** Pure: a save's failure as the person should read it. A "new" save that fails after its initiative was made throws a
 *  LaterSaveError; its message gains where that empty initiative is. Any other error is returned as it came. */
export function saveFailure(e: unknown): unknown {
    return e instanceof LaterSaveError
        ? new Error(
              `${e.message} The new initiative “${passageFirstLine(e.created.title, TOAST_TITLE_MAX)}” was made and is in Ideas, empty.`
          )
        : e;
}

function openInitiative(model: AgentsViewModel, oref: string): void {
    fireAndForget(() => openAddress(model, oref));
}

/** The later chunk a toast's Move to… moves: where it is now (`from`, an initiative's oref), the label it has there, and
 *  what names it on the next toast. `at` is where the button was pressed, where the picker opens. */
export interface LaterMove {
    from: string;
    label: string;
    text: string;
    at: { x: number; y: number };
    project: string;
    model?: AgentsViewModel;
}

/** Asks the shared picker for the initiative to move the chunk to (it leaves out the one the chunk is in, and has no New
 *  row), moves it, and toasts where it went. A picker closed with no pick moves nothing. A failure toasts. */
export async function moveSaved(m: LaterMove): Promise<void> {
    const to = await pickInitiative({ mode: "move", at: m.at, project: m.project, excluding: [m.from] });
    if (to == null) {
        return;
    }
    try {
        const moved = await moveLaterChunk(m.from, m.label, to);
        const model = m.model;
        pushToast(
            movedToast({
                title: moved.title,
                text: m.text,
                open: model != null ? () => openInitiative(model, to) : undefined,
            })
        );
    } catch (e) {
        pushFailed("move it", e);
    }
}

/** Toasts a save, its Move to… wired to moveSaved. Returns the toast's id. */
export function pushSaved(i: LaterSaved): number {
    return pushToast(
        savedToast(i, (at) =>
            fireAndForget(() =>
                moveSaved({
                    from: i.initiative.oref,
                    label: i.label,
                    text: i.text,
                    at: at ?? { x: window.innerWidth - 24, y: window.innerHeight - 24 },
                    project: i.project,
                    model: i.model,
                })
            )
        )
    );
}
