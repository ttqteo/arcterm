// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A board's draft window (chatbubbledraft.ts): what the board's + opens, standing where a bubble's chat window stands (the
// Agent surface places it, agentsurface.tsx). No agent is behind it: a bar like a window's ("New agent", draft, the
// board's project; Split and Fold, no Dock), an empty conversation, and a composer that looks like Chat's (its frame,
// type, placeholder and send button) with the Model/Effort pick on the row under it. It takes text and pasted files
// (an image, as Chat's box does); no `/` menu, `@` files or history. Enter sends the first message, which starts the agent (chatbubblestore.ts
// sendDraft); the message shows as pending here until the agent's own window takes this one's place.

import { sentRise } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { CornerDownLeft, Minus, PanelRight, PictureInPicture2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import type { AgentsViewModel } from "./agents";
import { AttachmentTray } from "./attachmenttray";
import { draftAttachKey, draftHasContent, draftOf, withDraft, type BoardDraft } from "./chatbubbledraft";
import { boardDraftsAtom, draftSentAtom, sendDraft } from "./chatbubblestore";
import { BAR_BUTTON } from "./chatbubbleview";
import { youBubbleBox } from "./chatconversation";
import { ChatEditor, type EditorLike } from "./chateditor";
import { attachmentBlocker, useComposerAttachments } from "./composerattachments";
import { LaunchModelPicker } from "./launchermodelpicker";
import { ProjectName } from "./projectnametext";
import { useProjectLabel } from "./projectsstore";

// Chat's box (chatcomposer.tsx): one line high when empty, growing to about eight lines, then scrolling
const BOX_MIN_H = 27;
const BOX_MAX_H = 200;

/** The bar over the draft window: a hollow state dot (nothing runs yet), "New agent", draft and the board's project, then
 *  Split (beside the board, or back over it) and Fold (back to the +, the text kept). 36 px, as an agent window's bar. */
function DraftBar({
    project,
    split,
    onSplit,
    onFold,
}: {
    project: string;
    split: boolean;
    onSplit: () => void;
    onFold: () => void;
}) {
    return (
        <div
            data-bubble-window-bar
            data-bubble-draft-bar
            className="flex h-[36px] shrink-0 select-none items-center gap-[8px] border-b border-border bg-surface px-[12px]"
        >
            <span
                aria-hidden
                data-bubble-draft-state
                className="h-[8px] w-[8px] flex-none rounded-full border border-dashed border-ink-faint"
            />
            <span className="min-w-0 truncate text-[12px] font-medium text-primary">New agent</span>
            <span className="flex-none text-[11px] text-muted">draft</span>
            <span title={project} className="min-w-0 flex-1 truncate text-[11px] text-ink-faint">
                <ProjectName project={project} />
            </span>
            <button
                type="button"
                data-bubble-split={split ? "column" : "window"}
                aria-label={split ? "Float the chat over the board" : "Split: chat beside the board"}
                title={split ? "Float the chat over the board" : "Split: chat beside the board"}
                onClick={onSplit}
                className={BAR_BUTTON}
            >
                {split ? <PictureInPicture2 size={14} aria-hidden /> : <PanelRight size={14} aria-hidden />}
            </button>
            <button
                type="button"
                aria-label="Fold to bubble"
                title="Fold: the draft is kept on the +"
                onClick={onFold}
                className={BAR_BUTTON}
            >
                <Minus size={14} aria-hidden />
            </button>
        </div>
    );
}

/** The draft window's content: its bar, the conversation (empty, or the sent message pending) and the composer. */
export function BubbleDraft({
    model,
    board,
    split,
    onSplit,
    onFold,
}: {
    model: AgentsViewModel;
    board: BoardSplit;
    split: boolean;
    onSplit: () => void;
    onFold: () => void;
}) {
    const key = boardKey(board);
    const sentAtom = useMemo(() => selectAtom(draftSentAtom, (s) => (s?.board === key ? s : null)), [key]);
    const sent = useAtomValue(sentAtom);
    // the message sent rises from the box into the conversation, as Chat's pending one does
    const rise = usePartMotion(sentRise);
    return (
        <>
            <DraftBar project={board.project} split={split} onSplit={onSplit} onFold={onFold} />
            <div className="flex min-h-0 flex-1 flex-col bg-background">
                {sent == null ? (
                    <div
                        data-bubble-draft-empty
                        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 px-6 text-center"
                    >
                        <span className="max-w-full text-[13px] text-primary [overflow-wrap:anywhere]">
                            New agent in <ProjectName project={board.project} />
                        </span>
                        <span className="text-[12px] text-muted">It starts when you send the first message.</span>
                    </div>
                ) : (
                    <motion.div
                        {...rise}
                        data-bubble-draft-pending
                        style={{ transformOrigin: "bottom right" }}
                        className="flex min-h-0 flex-1 flex-col justify-end gap-2 px-4 py-3"
                    >
                        {sent.text !== "" ? (
                            <div
                                className={cn(youBubbleBox(), "self-end whitespace-pre-wrap [overflow-wrap:anywhere]")}
                            >
                                {sent.text}
                            </div>
                        ) : null}
                        {sent.images > 0 ? (
                            <span className="self-end text-[12px] text-muted">
                                {sent.images === 1 ? "1 file attached" : `${sent.images} files attached`}
                            </span>
                        ) : null}
                        <div role="status" className="flex items-center gap-1.5 text-[12px] text-muted">
                            <span aria-hidden className="pulse-dot h-[6px] w-[6px] flex-none rounded-full bg-accent" />
                            Starting Claude Code…
                        </div>
                    </motion.div>
                )}
                <DraftComposer model={model} board={board} sending={sent != null} onFold={onFold} />
            </div>
        </>
    );
}

// The composer: Chat's frame with a plain editor in it, the attached files over it, and the Model/Effort pick under it.
// Its text, pick and files are the board's draft, so a fold keeps them and another board has its own.
function DraftComposer({
    model,
    board,
    sending,
    onFold,
}: {
    model: AgentsViewModel;
    board: BoardSplit;
    sending: boolean;
    onFold: () => void;
}) {
    const key = boardKey(board);
    const draftAtom = useMemo(() => selectAtom(boardDraftsAtom, (d) => draftOf(d, key)), [key]);
    const draft = useAtomValue(draftAtom);
    const projectShown = useProjectLabel(board.project);
    const set = (patch: Partial<BoardDraft>) => globalStore.set(boardDraftsAtom, (d) => withDraft(d, key, patch));
    const att = useComposerAttachments({ keep: true, draftKey: draftAttachKey(key) });
    const editorRef = useRef<EditorLike>(null);
    const told = useRef(draft.text);
    const [menuOpen, setMenuOpen] = useState(false);
    // the window opens to type in
    useEffect(() => {
        editorRef.current?.focus({ preventScroll: true });
    }, []);
    const blocker = attachmentBlocker(att.attachments);
    const ready = !sending && blocker == null && draftHasContent(draft, att.attachments.length);
    const send = () => {
        if (ready) {
            void sendDraft(model, board);
        }
    };
    return (
        <div className="flex flex-none flex-col gap-1 px-[12px] pb-[10px] pt-[6px]">
            <div
                data-bubble-draft-box
                className="relative flex w-full flex-col rounded-[14px] border border-edge-mid bg-surface-raised shadow-popover-soft transition-colors duration-[140ms] focus-within:border-edge-strong motion-reduce:transition-none"
            >
                <div className="flex flex-col gap-2 py-[7px] pl-[10px] pr-[8px]">
                    {sending ? null : (
                        <AttachmentTray items={att.attachments} onRemove={att.remove} onRetry={att.retry} />
                    )}
                    <div className="flex items-center gap-x-2.5">
                        <div className="min-w-0 flex-1">
                            <ChatEditor
                                ref={editorRef}
                                value={sending ? "" : draft.text}
                                readOnly={sending}
                                minHeight={BOX_MIN_H}
                                maxHeight={BOX_MAX_H}
                                placeholder={
                                    sending ? "Starting Claude Code…" : `Message a new agent in ${projectShown}`
                                }
                                className="text-[14px] text-primary"
                                dataAttrs={{ "data-bubble-draft-input": "" }}
                                onChange={(t) => {
                                    if (t !== told.current && !sending) {
                                        told.current = t;
                                        set({ text: t });
                                    }
                                }}
                                onPasteFiles={(e) => {
                                    att.onPaste(e as never);
                                    return e.defaultPrevented;
                                }}
                                onKeyDown={(e) => {
                                    if (e.nativeEvent.isComposing) {
                                        return;
                                    }
                                    // Enter sends; Shift+Enter is the new line
                                    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
                                        e.preventDefault();
                                        send();
                                        return;
                                    }
                                    // Escape shuts the model menu first (a pick keeps it open), then folds the window
                                    if (e.key === "Escape") {
                                        e.preventDefault();
                                        if (menuOpen) {
                                            setMenuOpen(false);
                                        } else {
                                            onFold();
                                        }
                                    }
                                }}
                            />
                        </div>
                        <button
                            type="button"
                            data-bubble-draft-send
                            title={blocker ?? "Send: starts the agent"}
                            aria-label="Send"
                            onClick={send}
                            disabled={!ready}
                            className="relative flex h-[28px] w-[28px] flex-none cursor-pointer items-center justify-center rounded-full bg-transparent text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
                        >
                            <CornerDownLeft size={16} strokeWidth={2} aria-hidden />
                        </button>
                    </div>
                </div>
            </div>
            {/* this launch only: the pick is the draft's and never a default (launchermodel.ts). The menu opens upward, from the
                window's foot, and has no Account row: a draft passes no accounts. */}
            <div data-bubble-draft-model className="flex items-center">
                <LaunchModelPicker
                    current={draft.model}
                    effort={draft.effort}
                    open={menuOpen}
                    above
                    onModel={(m) => set({ model: m })}
                    onEffort={(level) => set({ effort: level })}
                    onOpenChange={setMenuOpen}
                />
            </div>
        </div>
    );
}
