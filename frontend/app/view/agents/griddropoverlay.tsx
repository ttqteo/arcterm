// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The zones that appear over a grid cell while an agent is being dragged: centre swaps (or replaces), an edge
// splits the cell along it (only the edges the cell can be split along are offered), and with Alt (Option) held the
// whole cell types the dragged agent's @mention at its prompt. Over a board's cell the one zone is the whole cell, "Add as
// bubble", wherever the pointer is: the drop attaches the agent to the board (boardbubblesstore.ts attachToBoard) and
// moves neither the focus nor the grid. A cell that takes no drop (a board being dragged, or a board over which the
// agent cannot be a bubble) has no overlay at all. One overlay per cell, a child of the cell, so it is exactly the
// cell's size; it renders nothing at all unless an agent drag is active, and never over the cell being dragged.

import { pushToast } from "@/app/cockpit/notificationstore";
import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { focusTerm, pasteIntoTerm } from "@/app/view/term/termpaste";
import { isMacOS } from "@/util/platformutil";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { canBeBubble } from "../boards/boardbubbles";
import { attachToBoard } from "../boards/boardbubblesstore";
import { boardCellRef } from "../boards/boardcell";
import { agentDragAtom, endAgentDrag } from "./agentdragstore";
import type { DropZone, GridState } from "./agentgrid";
import { mentionToken } from "./agentrowmodel";
import { cellInputOf, chatInputOf } from "./cellinput";
import { insertIntoChatBox } from "./chatinsert";
import {
    AGENT_DRAG_MIME,
    allowedZones,
    isAgentDrag,
    mentionDropText,
    resolveDrop,
    zoneBox,
    zoneFromPoint,
    zoneLabel,
} from "./griddrop";
import { currentGrid, dropAgentOnGrid, type GridModel } from "./gridstore";

interface OverlayProps {
    model: GridModel;
    id: string; // the cell's agent, or its board cell's id
    grid: GridState; // the grid the surface drew (what the overlay shows; a drop re-reads the grid)
    mentionTo: string | null; // the cell's terminal block when its prompt takes an @mention (griddrop.ts mentionTarget)
    cell?: unknown; // no longer read: a board is dropped on no cell, so the cell's tab is not needed (the surface still passes it)
}

// read per render: at module load setPlatform has not run yet, so the platform still reads as macOS
const mentionKey = () => (isMacOS() ? "⌥" : "Alt");

const FOCUS_DELAY_MS = 120; // let the xterm become visible

// The drop leaves DOM focus on the row that was dragged; hand it to the cell that took the agent so typing goes there.
function focusCellSoon(id: string): void {
    window.setTimeout(() => cellInputOf(document, id)?.focus({ preventScroll: true }), FOCUS_DELAY_MS);
}

export function GridDropOverlay(props: OverlayProps) {
    const drag = useAtomValue(agentDragAtom);
    if (drag == null || drag.id === props.id) {
        return null;
    }
    // a fresh component per drag, so the hovered zone never outlives it
    return <ActiveOverlay {...props} dragId={drag.id} />;
}

function ActiveOverlay({ model, id, grid, mentionTo, dragId }: OverlayProps & { dragId: string }) {
    const [zone, setZone] = useState<DropZone | null>(null);
    const [mention, setMention] = useState(false);
    // The roster is read here, not at the drop: the zone must follow it (an agent that ends mid-drag stops being offered
    // the board). Only agents are read: a terminal is no bubble, and is not in this list.
    const agents = useAtomValue(model.agentsAtom);
    // the board this cell shows, when it is one: the drop makes the dragged agent its bubble
    const onBoard = boardCellRef(id);
    const dragged = agents.find((a) => a.id === dragId);
    const bubble = onBoard != null && canBeBubble(dragged, onBoard.project);
    const zones = allowedZones(grid, id, dragId, { bubble });
    const moving = grid.ids.includes(dragId);
    if (zones.length === 0) {
        // a board being dragged, or an agent that cannot be this board's bubble: nothing here takes the drop
        return null;
    }

    const zoneAt = (e: React.DragEvent<HTMLDivElement>): DropZone => {
        const z = zoneFromPoint(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
        return zones.includes(z) ? z : "center";
    };
    const onOver = (e: React.DragEvent<HTMLDivElement>) => {
        if (!isAgentDrag(e.dataTransfer.types)) {
            return;
        }
        e.preventDefault(); // a drop is only delivered to a target that accepted the dragover
        const mentioning = mentionTo != null && e.altKey;
        if (mentioning !== mention) {
            setMention(mentioning);
        }
        e.dataTransfer.dropEffect = mentioning ? "copy" : "move";
        const z = zoneAt(e);
        if (z !== zone) {
            setZone(z);
        }
    };
    const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
        if (!isAgentDrag(e.dataTransfer.types)) {
            return;
        }
        e.preventDefault();
        const dropped = e.dataTransfer.getData(AGENT_DRAG_MIME) || dragId;
        const picked = zoneAt(e);
        setZone(null);
        setMention(false);
        endAgentDrag();
        if (mentionTo != null && e.altKey) {
            // typed, not sent: the person writes the message after it and presses Enter. A cell that shows Chat takes it
            // in its message box (and focuses it): the xterm under the chat layer is not typed into.
            if (chatInputOf(document, id) != null) {
                if (!insertIntoChatBox(id, mentionDropText(dropped))) {
                    pushToast({ title: "The message box is not ready for input", message: "", level: "warn" });
                }
                return;
            }
            if (!pasteIntoTerm(mentionTo, mentionDropText(dropped))) {
                pushToast({ title: "The terminal is not ready for input", message: "", level: "warn" });
                return;
            }
            focusTerm(mentionTo);
            return;
        }
        if (onBoard != null) {
            // The agent becomes the board's last bubble (and so the chat it reads). Nothing else moves: not the focus, not
            // the grid. The roster is read now, not at render, so the reader sync sees the tabs as they are at the drop.
            attachToBoard(onBoard, dropped, globalStore.get(model.agentsAtom));
            return;
        }
        // dropAgentOnGrid's index is a position in the grid it reads now (currentGrid), which can have moved on since
        // this overlay rendered; a target that has left the grid takes no drop
        const target = resolveDrop(currentGrid(model), id, dropped, picked);
        if (target == null) {
            return;
        }
        dropAgentOnGrid(model, dropped, target.index, target.zone);
        focusCellSoon(dropped);
    };

    // a board takes the whole cell whatever the pointer's zone; an agent's cell previews the half it will take
    const box = mention || (onBoard != null && zone != null) ? FULL_BOX : zone != null ? zoneBox(zone) : null;
    return (
        <motion.div
            aria-hidden="true"
            data-agent-drop-overlay={id}
            data-drop-zones={zones.join(" ")}
            data-drop-zone={zone ?? ""}
            onDragEnter={onOver}
            onDragOver={onOver}
            onDragLeave={() => {
                setZone(null);
                setMention(false);
            }}
            onDrop={onDrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="absolute inset-0 z-30 bg-background/40"
        >
            <ZoneHighlight box={box}>
                {box != null && zone != null ? (
                    <span className="flex flex-col items-center gap-[2px] text-[12px] font-semibold text-accent-soft">
                        {mention ? `Mention ${mentionToken(dragId)}` : zoneLabel(zone, moving, onBoard != null)}
                        {mentionTo != null && !mention ? (
                            <span className="text-[10.5px] font-medium text-muted">hold {mentionKey()} to mention</span>
                        ) : null}
                    </span>
                ) : null}
            </ZoneHighlight>
        </motion.div>
    );
}

const FULL_BOX = { left: 0, top: 0, width: 100, height: 100 };

// The highlighted half (or the whole cell) the drop would take. Once shown it stays mounted for the drag and glides on
// the shape spring from zone to zone, as VS Code's editor drop target does, instead of jumping; when the pointer leaves
// the cell it fades out where it was, so coming back fades it in there rather than sliding in from a corner.
function ZoneHighlight({
    box,
    children,
}: {
    box: { left: number; top: number; width: number; height: number } | null;
    children: React.ReactNode;
}) {
    const [last, setLast] = useState(box);
    if (box != null && box !== last) {
        setLast(box);
    }
    const reduce = useReducedMotion();
    if (last == null) {
        return null;
    }
    const at = { left: `${last.left}%`, top: `${last.top}%`, width: `${last.width}%`, height: `${last.height}%` };
    return (
        <motion.div
            className={cn(
                "pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-[6px]",
                "border-2 border-dashed border-accent bg-accentbg"
            )}
            initial={{ opacity: 0, ...at }}
            animate={{ opacity: box != null ? 1 : 0, ...at }}
            transition={
                reduce
                    ? { duration: 0 }
                    : {
                          left: MOTION.spring,
                          top: MOTION.spring,
                          width: MOTION.spring,
                          height: MOTION.spring,
                          opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                      }
            }
        >
            {children}
        </motion.div>
    );
}
