// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One message of a peer agent's page (peerpane.tsx), drawn as Chat draws it: diagrams, formulas, the step checklist and a
// reviewer's verdict in a reply; pills and folded pastes in a prompt. Left out is what acts on this machine or reads its
// disk: a command has no Run, and a picture or a visual is named with the machine that holds it. A path inside the agent's
// folder opens in its rail (peerrail.tsx), which reads it from that machine; any other path is text. Under a message is
// Chat's row with what works from here: Copy, Pin and when it was sent, the first two on its right-click menu too.

import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { memo, useContext, useMemo, type ContextType, type MouseEvent, type ReactNode } from "react";
import { BubbleCopy, PinContext, youBubbleBox } from "./chatconversation";
import { splitAttachments } from "./chatfiles";
import { linkAt } from "./chatlink";
import { FilesElsewhereContext, ImageNamed } from "./chatlocalimage";
import type { PinSource } from "./chatpins";
import { stepsPartKey, type PlacedSteps } from "./chatsteplist";
import { ChatStepsHost, StepsPart } from "./chatsteplistview";
import { TaggedPromptText } from "./chattagblock";
import { ChatVerdictCard } from "./chatverdictcard";
import { CouncilText } from "./councilchat";
import { PathLinkContext, type PathOpener } from "./pathlinkcontext";
import type { PeerMessage } from "./peerparts";
import { openPeerFile, peerRailId, peerRelPath } from "./peerrailstore";

/** Tells the messages in it which machine and agent they are from, where each turn's checklist draws (peerStepLists), and
 *  what is pinned (useChatPins). */
export function PeerMessagesHost({
    machine,
    agent: { tabid, cwd },
    steps,
    pins,
    children,
}: {
    machine: string;
    agent: AgentInfo;
    steps: ReadonlyMap<string, PlacedSteps | null>;
    pins: ContextType<typeof PinContext>;
    children: ReactNode;
}) {
    const opener = useMemo<PathOpener>(
        () => ({
            can: (path) => peerRelPath(cwd, path) != null,
            open: (path, line) => openPeerFile(peerRailId(machine, tabid), peerRelPath(cwd, path) ?? path, line),
        }),
        [machine, tabid, cwd]
    );
    return (
        <FilesElsewhereContext.Provider value={machine}>
            <PathLinkContext.Provider value={opener}>
                <PinContext.Provider value={pins}>
                    <ChatStepsHost placed={steps}>{children}</ChatStepsHost>
                </PinContext.Provider>
            </PathLinkContext.Provider>
        </FilesElsewhereContext.Provider>
    );
}

// memo: a reply being written redraws the page on each tick, and the text of the others has not changed
export const PeerProse = memo(function PeerProse({ text }: { text: string }) {
    return <CouncilText text={text} className="spot-ink text-[14px] text-primary" sections />;
});

// a message's right-click menu: Copy text and Pin. Over selected text the system's own stands, which copies the selection
function usePeerMenu(pin: PinSource | null): ((e: MouseEvent) => void) | undefined {
    const pins = useContext(PinContext);
    if (pin == null) {
        return undefined;
    }
    return (e) => {
        if ((window.getSelection()?.toString() ?? "") !== "") {
            return;
        }
        const link = linkAt(e.target);
        const copy = (text: string) => void navigator.clipboard.writeText(text);
        ContextMenuModel.getInstance().showContextMenu(
            [
                ...(link != null ? [{ label: "Copy link", click: () => copy(link) }] : []),
                { label: "Copy text", click: () => copy(pin.text) },
                ...(pins != null
                    ? [
                          { type: "separator" as const },
                          { label: pins.pinned.has(pin.uuid) ? "Unpin" : "Pin", click: () => pins.toggle(pin) },
                      ]
                    : []),
            ],
            e,
            { compact: true }
        );
    };
}

/** `pin` is what the reply is pinned by (peerPinSource); null draws no row under it. */
export function PeerReply({ message, pin }: { message: PeerMessage; pin: PinSource | null }) {
    const onContextMenu = usePeerMenu(pin);
    return (
        // mb-3: the gap the row sits in, as under a reply in Chat
        <div onContextMenu={onContextMenu} className="group relative mb-3 flex flex-col gap-[14px]">
            {message.pieces.map((p, i) => {
                const key = stepsPartKey(message.key, i);
                return p.kind === "prose" ? (
                    <StepsPart key={key} partKey={key}>
                        <PeerProse text={p.text} />
                    </StepsPart>
                ) : (
                    <ChatVerdictCard key={key} verdictKey={key} verdict={p.verdict} mode={{ mode: "static" }} />
                );
            })}
            {pin != null ? <BubbleCopy text={pin.text} align="left" at={pin.at} pin={pin} /> : null}
        </div>
    );
}

/** `uuid` and `at` are what the prompt is pinned by (peerPinSource); one on its way has neither, and no row under it. */
export const PeerPrompt = memo(function PeerPrompt({
    text,
    machine,
    uuid,
    at,
}: {
    text: string;
    machine: string;
    uuid?: string;
    at?: number;
}) {
    const said = splitAttachments(text);
    const paths = [...said.files, ...said.images];
    // a message of only pictures or files has no line to list it by, and no row, as in Chat
    const pin: PinSource | null = uuid != null && said.text.trim() !== "" ? { uuid, who: "you", text, at } : null;
    const onContextMenu = usePeerMenu(pin);
    return (
        <div
            onContextMenu={onContextMenu}
            className={cn("group relative flex flex-col items-start gap-[6px]", youBubbleBox())}
        >
            {said.text.trim() !== "" ? (
                <div className="min-w-0 max-w-full">
                    <TaggedPromptText text={said.text.trim()} />
                </div>
            ) : null}
            {paths.map((p) => (
                <ImageNamed key={p} path={p} why={`on ${machine}`} />
            ))}
            {pin != null ? <BubbleCopy text={text} align="right" at={at} pin={pin} /> : null}
        </div>
    );
});
