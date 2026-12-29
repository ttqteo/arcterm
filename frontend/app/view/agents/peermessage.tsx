// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One message of a peer agent's page (peerpane.tsx), drawn as Chat draws it: diagrams, formulas, the step checklist and a
// reviewer's verdict in a reply; pills and folded pastes in a prompt. Left out is what acts on this machine or reads its
// disk: a command has no Run, a path is no link, and a picture or a visual is named with the machine that holds it.

import { cn } from "@/util/util";
import { memo, type ReactNode } from "react";
import { youBubbleBox } from "./chatconversation";
import { splitAttachments } from "./chatfiles";
import { FilesElsewhereContext, ImageNamed } from "./chatlocalimage";
import { stepsPartKey, type PlacedSteps } from "./chatsteplist";
import { ChatStepsHost, StepsPart } from "./chatsteplistview";
import { TaggedPromptText } from "./chattagblock";
import { ChatVerdictCard } from "./chatverdictcard";
import { CouncilText } from "./councilchat";
import type { PeerMessage } from "./peerparts";

/** Tells the messages in it which machine they are from, and where each turn's checklist draws (peerStepLists). */
export function PeerMessagesHost({
    machine,
    steps,
    children,
}: {
    machine: string;
    steps: ReadonlyMap<string, PlacedSteps | null>;
    children: ReactNode;
}) {
    return (
        <FilesElsewhereContext.Provider value={machine}>
            <ChatStepsHost placed={steps}>{children}</ChatStepsHost>
        </FilesElsewhereContext.Provider>
    );
}

// memo: a reply being written redraws the page on each tick, and the text of the others has not changed
export const PeerProse = memo(function PeerProse({ text }: { text: string }) {
    return <CouncilText text={text} className="text-[14px] text-primary" sections />;
});

export function PeerReply({ message }: { message: PeerMessage }) {
    return (
        <div className="flex flex-col gap-[14px]">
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
        </div>
    );
}

export const PeerPrompt = memo(function PeerPrompt({ text, machine }: { text: string; machine: string }) {
    const said = splitAttachments(text);
    const paths = [...said.files, ...said.images];
    return (
        <div className={cn("relative flex flex-col items-start gap-[6px]", youBubbleBox())}>
            {said.text.trim() !== "" ? (
                <div className="min-w-0 max-w-full">
                    <TaggedPromptText text={said.text.trim()} />
                </div>
            ) : null}
            {paths.map((p) => (
                <ImageNamed key={p} path={p} why={`on ${machine}`} />
            ))}
        </div>
    );
});
