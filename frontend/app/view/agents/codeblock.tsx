// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { pushToast } from "@/app/cockpit/notificationstore";
import { CopyButton } from "@/app/element/copybutton";
import { cn } from "@/util/util";
import { useAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { Play, SquareTerminal } from "lucide-react";
import { useMemo } from "react";
import { chatBoxText, submitIntoChatBox } from "./chatinsert";
import { useChatSelfId } from "./chatrefbadge";
import { isCompactBlock, isPromptedCommand, isRunnableLang, runnableCommand } from "./coderun";
import { runInTerminal } from "./coderunstore";
import { highlightCode, isPlainLang, type CodeToken } from "./highlight";
import { PINNED_PROMPT_HEIGHT_VAR } from "./pinnedpromptbar";
import { shellLine } from "./shellhighlight";

// Wrap long lines instead of scrolling sideways, on by default. One mode for every code block, kept across
// reloads (atomWithStorage convention, see cockpitprefsstore.ts).
const codeWrapAtom = atomWithStorage<boolean>("cockpit.codeblock.wrap", true);

// Styled fenced-code block for transcript prose (Wave-transcript-feed.dc.html code block); a one-line command is a
// compact row instead (isCompactBlock).
// lang label + optional path + wrap/copy affordances + line-number gutter + tokenized source.
export function CodeBlock({ code, lang, path }: { code: string; lang?: string; path?: string }) {
    const [wrap, setWrap] = useAtom(codeWrapAtom);
    const body = code.replace(/\n$/, "");
    const lines = body.split("\n");
    const plain = isPlainLang(lang);
    // a shell block, or one with no language that is all prompted commands (`! task install`)
    const shell = isRunnableLang(lang) || isPromptedCommand(code, lang);
    // the whole block at once, by its language's grammar (a docstring spans lines); a streaming reply re-runs it per chunk
    const coloured = useMemo(() => (shell || plain ? null : highlightCode(body, lang)), [body, lang, shell, plain]);
    // a shell block in the shell's colours (the command apart from its arguments), as Chat's bash box draws it
    const tokens = (ln: string, i: number): CodeToken[] =>
        shell ? shellLine(ln) : plain ? [{ t: ln || " ", cls: "text-syntax-ident" }] : coloured![i];
    // a shell block is a command the reply means you to run. In a Chat, Run sends it to that agent as a `! command`, as if
    // typed in its box (Claude Code's bash mode: the output lands in the conversation, and the agent sees it); a draft in
    // the box is never overwritten for it. Outside a Chat, or with no box to take it, it types into a new terminal.
    const selfId = useChatSelfId();
    const command = shell ? runnableCommand(code) : undefined;
    const runLabel = selfId != null ? "Run in this agent (! in Chat)" : "Run in a new terminal";
    // In a Chat a second button runs it in a new terminal docked under the agent instead: for a command that keeps
    // running (a server, a watcher), which as a `!` would hold the agent's bash mode and show its output only in the TUI.
    // The agent does not see that output. Outside a Chat Run already does this, so there is no second button.
    const belowLabel = "Run in a terminal below";
    const runIn = (where: "agent" | "below") => {
        if (command == null) {
            return;
        }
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
    // One line with no language or a shell's (a command, most often): one compact row, as Claude Desktop draws it, the
    // line wrapped, then Run (▷) and Copy as icons at its right; no head, no line number. It is as wide as its command
    // (w-fit), up to the column, so `! task install` reads as a small box, not a bar across the Chat
    if (isCompactBlock(code, lang, path)) {
        return (
            <div
                data-code-compact=""
                className="my-1.5 flex w-fit max-w-full items-start gap-2 rounded-[8px] border border-border bg-surface-code py-[7px] pr-[8px] pl-[12px]"
            >
                <span
                    data-code-line
                    className="min-w-0 flex-1 whitespace-pre-wrap py-[2px] font-mono text-[12px] leading-[1.6] [overflow-wrap:anywhere]"
                >
                    {tokens(lines[0], 0).map((tk, k) => (
                        <span key={k} className={tk.cls}>
                            {tk.t}
                        </span>
                    ))}
                </span>
                <span className="flex flex-none items-center gap-[2px] text-muted">
                    {command != null ? (
                        <button
                            type="button"
                            data-code-run=""
                            aria-label={runLabel}
                            title={runLabel}
                            onClick={() => runIn("agent")}
                            className="flex size-[24px] cursor-pointer items-center justify-center rounded-[5px] hover:bg-surface-hover hover:text-primary"
                        >
                            <Play size={13} strokeWidth={2} />
                        </button>
                    ) : null}
                    {command != null && selfId != null ? (
                        <button
                            type="button"
                            data-code-run-below=""
                            aria-label={belowLabel}
                            title={belowLabel}
                            onClick={() => runIn("below")}
                            className="flex size-[24px] cursor-pointer items-center justify-center rounded-[5px] hover:bg-surface-hover hover:text-primary"
                        >
                            <SquareTerminal size={13} strokeWidth={2} />
                        </button>
                    ) : null}
                    <span
                        data-code-copy
                        className="flex size-[24px] items-center justify-center rounded-[5px] hover:bg-surface-hover"
                    >
                        <CopyButton
                            title="Copy code"
                            content={code}
                            className="text-[12px] text-muted hover:text-primary"
                        />
                    </span>
                </span>
            </div>
        );
    }
    // The head sticks to the top of the transcript's scroller while a long block scrolls past, so Wrap and Copy stay in
    // reach; below the pinned prompt when one shows (PINNED_PROMPT_HEIGHT_VAR), and under it (z-[5] < its z-10) as the
    // band slides. overflow-clip, not -hidden: it rounds the corners without making the block a scroller, which would
    // pin the head to the block itself.
    return (
        <div className="my-1.5 overflow-clip rounded-[10px] border border-border bg-surface-code">
            <div
                data-code-head
                className="sticky z-[5] flex select-none items-center gap-2 border-b border-edge-faint bg-surface px-[11px] py-[7px]"
                style={{ top: `var(${PINNED_PROMPT_HEIGHT_VAR}, 0px)` }}
            >
                {lang ? (
                    <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-accent">{lang}</span>
                ) : null}
                {path ? <span className="text-[10.5px] text-muted">{path}</span> : null}
                <div className="flex-1" />
                {command != null ? (
                    <button
                        type="button"
                        title={runLabel}
                        onClick={() => runIn("agent")}
                        className={cnHeadButton("text-muted hover:text-accent")}
                    >
                        <Play size={9} strokeWidth={2.5} />
                        Run
                    </button>
                ) : null}
                {command != null && selfId != null ? (
                    <button
                        type="button"
                        data-code-run-below=""
                        title={belowLabel}
                        onClick={() => runIn("below")}
                        className={cnHeadButton("text-muted hover:text-accent")}
                    >
                        <SquareTerminal size={10} strokeWidth={2.5} />
                        Run below
                    </button>
                ) : null}
                <button
                    type="button"
                    aria-pressed={wrap}
                    title={wrap ? "Scroll long lines" : "Wrap long lines"}
                    onClick={() => setWrap(!wrap)}
                    className={cnHeadButton(wrap ? "text-accent" : "text-muted")}
                >
                    Wrap
                </button>
                {/* in the head's right end, the block's top-right corner: outside the scroller under it, so it stays put
                    when a long line scrolls */}
                <span data-code-copy className="flex">
                    <CopyButton title="Copy code" content={code} className="text-[12px] text-muted" />
                </span>
            </div>
            <div className="overflow-x-auto">
                <div className={cn("py-[9px]", !wrap && "min-w-min")}>
                    {lines.map((ln, i) => (
                        <div
                            key={i}
                            className={cn("flex font-mono text-[12px] leading-[1.75]", !wrap && "whitespace-pre")}
                        >
                            <span className="w-[34px] shrink-0 select-none pr-[14px] text-right text-ink-faint">
                                {i + 1}
                            </span>
                            {/* one line's text, without its number: what Chat's focus read quotes a code block from */}
                            <span
                                data-code-line
                                className={cn(
                                    "pr-4",
                                    wrap && "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]"
                                )}
                            >
                                {tokens(ln, i).map((tk, k) => (
                                    <span key={k} className={tk.cls}>
                                        {tk.t}
                                    </span>
                                ))}
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function cnHeadButton(color: string): string {
    return (
        "flex items-center gap-[5px] rounded-sm border border-edge-mid px-2 py-[3px] " +
        "text-[9.5px] tracking-[0.03em] hover:border-edge-strong " +
        color
    );
}
