// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whether an agent is being dragged (from a tree row or a cell's bar), and which one. The drop overlays
// (griddropoverlay.tsx) exist only while this is set, so nothing sits over xterm the rest of the time.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { AGENT_DRAG_MIME, TREE_ITEM_MIME, type TreeDragItem } from "./griddrop";

// Cast like listNavAtom: with strictNullChecks off, atom<T | null>(null) resolves to the read-only overload.
export const agentDragAtom = atom<{ id: string } | null>(null) as PrimitiveAtom<{ id: string } | null>;

// The list item being dragged (a row of the Agent list: agent, lead, run or board, or a block's divider in By work),
// while its drag is on. The drop gaps between the rows exist only while this is set.
export const treeDragAtom = atom<TreeDragItem | null>(null) as PrimitiveAtom<TreeDragItem | null>;

// The drop gap a list drag is over (its data-drop-gap id), set by the list's drop zone from the gap nearest the pointer.
// Cleared with the drag, so the next one does not start with a line already lit.
export const activeGapAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

interface DragSource {
    dataTransfer: { setData(format: string, data: string): void; effectAllowed: string } | null;
    currentTarget?: EventTarget | null;
}

// The row or bar being dragged fades to half, as VS Code dims a tree row it drags, so the eye keeps where the drag
// came from. A Web Animation rather than a class: the many row components keep no drag state and never re-render for
// it, and reverse() fades it back from wherever it is if the drag ends mid-fade.
const SOURCE_DIM = 0.5;
let dimmed: Animation | null = null;

function reducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function dimSource(target: EventTarget | null | undefined): void {
    undimSource();
    if (typeof Element === "undefined" || !(target instanceof Element) || typeof target.animate !== "function") {
        return;
    }
    dimmed = target.animate([{ opacity: 1 }, { opacity: SOURCE_DIM }], {
        duration: reducedMotion() ? 0 : 140,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "forwards",
    });
}

function undimSource(): void {
    const anim = dimmed;
    dimmed = null;
    if (anim == null) {
        return;
    }
    anim.onfinish = () => anim.cancel();
    anim.reverse();
}

let disarm: (() => void) | null = null;
let armedAt = 0;
let pending: ReturnType<typeof setTimeout> | null = null;
const FAILSAFE_GRACE_MS = 300;

// A drag whose source unmounts mid-drag (its agent exits) never fires dragend, which would leave the overlays up
// for good. dragend and drop reach window last (bubbling, after React's own handlers, so the overlay's onDrop has
// already run). pointermove and keydown mean the drag is over only once the grace period since the latest begin has
// passed (a stray one right after the start must not end it), and a pointermove only when no button is held: a
// native drag holds the primary button down, so a pointer event that does arrive during one is not the end of it.
function armFailsafe(): void {
    armedAt = performance.now();
    if (typeof window === "undefined" || disarm != null) {
        return;
    }
    const stop = () => endAgentDrag();
    const late = () => {
        if (performance.now() - armedAt > FAILSAFE_GRACE_MS) {
            endAgentDrag();
        }
    };
    const onMove = (e: PointerEvent) => {
        if (e.buttons === 0) {
            late();
        }
    };
    const onKey = late;
    window.addEventListener("dragend", stop);
    window.addEventListener("drop", stop);
    window.addEventListener("pointermove", onMove, { capture: true });
    window.addEventListener("keydown", onKey, { capture: true });
    disarm = () => {
        window.removeEventListener("dragend", stop);
        window.removeEventListener("drop", stop);
        window.removeEventListener("pointermove", onMove, { capture: true });
        window.removeEventListener("keydown", onKey, { capture: true });
        disarm = null;
    };
}

// What the tick sets once it fires: the agent (null for a drag no cell can take: a run, a board, a block's divider) and the
// list item.
let pendingTree: TreeDragItem | null = null;

function schedule(id: string | null, source: EventTarget | null | undefined): void {
    if (pending != null) {
        clearTimeout(pending);
    }
    // the source dims after the tick too: the browser takes its drag image from the row as dragstart leaves it
    pending = setTimeout(() => {
        pending = null;
        if (id != null) {
            globalStore.set(agentDragAtom, { id });
        }
        if (pendingTree != null) {
            globalStore.set(treeDragAtom, pendingTree);
        }
        dimSource(source);
    }, 0);
}

// onDragStart of anything that can be dropped on the grid. The drag data is only writable here, so it is set at once;
// the atom, which mounts the drop overlays, waits a tick: Chromium can cancel a drag the instant it starts when the
// page changes inside dragstart.
export function beginAgentDrag(e: DragSource, id: string): void {
    const dt = e.dataTransfer;
    if (dt == null) {
        return;
    }
    dt.setData(AGENT_DRAG_MIME, id);
    dt.effectAllowed = "move";
    armFailsafe();
    pendingTree = null;
    schedule(id, e.currentTarget);
}

// onDragStart of a row that heads an item of the Agent list, reached by the event bubbling up from an agent row's own
// beginAgentDrag (which has already queued the tick, so this only adds the item to it), or on its own for a run, a
// board or a block's divider (`{ divider: <block key> }`), which no grid cell takes.
export function beginTreeDrag(e: DragSource, item: TreeDragItem): void {
    const dt = e.dataTransfer;
    if (dt == null) {
        return;
    }
    dt.setData(TREE_ITEM_MIME, JSON.stringify(item));
    dt.effectAllowed = "move";
    pendingTree = item;
    if (pending == null) {
        armFailsafe();
        schedule(null, e.currentTarget);
    }
}

// The timer goes first, so a dragend that beats it is not undone by it.
export function endAgentDrag(): void {
    if (pending != null) {
        clearTimeout(pending);
        pending = null;
    }
    pendingTree = null;
    globalStore.set(agentDragAtom, null);
    globalStore.set(treeDragAtom, null);
    globalStore.set(activeGapAtom, null);
    undimSource();
    disarm?.();
}
