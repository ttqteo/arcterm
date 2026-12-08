// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Running a command a reply wrote: the one action behind the Run button of a command block (codeblock.tsx) and of a
// `! cmd` code span inside a sentence (InlineCommand below), so the two do the same thing wherever the command stands.
// In a Chat, Run sends it to that agent as a `! command`, as if typed in its box (Claude Code's bash mode: the output
// lands in the conversation, and the agent sees it); a draft in the box is never overwritten for it. Outside a Chat, or
// with no box to take it, it types into a new terminal. "below" runs it in a terminal docked under the agent instead,
// for a command that keeps running (a server, a watcher); only a block offers that, since a span is one short command
// in the middle of a sentence.

import { pushToast } from "@/app/cockpit/notificationstore";
import { Play } from "lucide-react";
import type { ReactNode } from "react";
import { chatBoxText, submitIntoChatBox } from "./chatinsert";
import { useChatSelfId } from "./chatrefbadge";
import { runnableCommand } from "./coderun";
import { runInTerminal } from "./coderunstore";

export interface CommandRun {
    // the Chat this reply is drawn in, null outside one (a transcript, a council)
    selfId: string | null;
    runLabel: string;
    belowLabel: string;
    runIn: (command: string, where: "agent" | "below") => void;
}

export function useRunCommand(): CommandRun {
    const selfId = useChatSelfId();
    const runLabel = selfId != null ? "Run in this agent (! in Chat)" : "Run in a new terminal";
    const belowLabel = "Run in a terminal below";
    const runIn = (command: string, where: "agent" | "below") => {
        if (selfId != null && where === "agent") {
            if (chatBoxText(selfId).trim() !== "") {
                pushToast({
                    level: "warn",
                    title: "The message box has a draft",
                    message: "Send or clear it first, so Run does not replace it.",
                });
                return;
            }
            if (submitIntoChatBox(selfId, `! ${command}`)) {
                return;
            }
        }
        runInTerminal(command, selfId ?? undefined).catch((e) =>
            pushToast({
                level: "warn",
                title: "Could not run the command",
                message: e instanceof Error ? e.message : String(e),
            })
        );
    };
    return { selfId, runLabel, belowLabel, runIn };
}

// A `! cmd` code span in a sentence (coderun.ts isInlineCommand): the command in the mark's tint, as much a must-read as
// a ==marked== sentence, and Run (▷) right after it, so a command named mid-sentence is as runnable as one in a block.
// The pair is inline-flex on the text's baseline, so it wraps with the prose instead of breaking the line.
export function InlineCommand({ code, children }: { code: string; children?: ReactNode }) {
    const { runLabel, runIn } = useRunCommand();
    const command = runnableCommand(code);
    return (
        <span data-command-inline="" className="inline-flex max-w-full items-center gap-[3px] align-baseline">
            <code data-command-mark>{children ?? code}</code>
            {command != null ? (
                <button
                    type="button"
                    data-command-run=""
                    aria-label={runLabel}
                    title={runLabel}
                    onClick={() => runIn(command, "agent")}
                    className="inline-flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted hover:bg-surface-hover hover:text-primary"
                >
                    <Play size={11} strokeWidth={2} />
                </button>
            ) : null}
        </span>
    );
}
