// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pill of a slash command or skill, drawn the one way wherever Chat shows one: in the message box (the command node,
// chateditorcmdpill.tsx), in the bubble of a command you sent and in the header of its output card (chatconversation.tsx),
// and in the copy of it that waits for the transcript (chatpane.tsx). The pill alone, with no bubble around it. A
// built-in is the accent colour with the `/` icon; a skill (a plugin's or the person's own command too, see
// `commandIsSkill`) is the `skill` colour with a ✦ where the icon is. Colours come from `@theme` tokens only.

import { cn } from "@/util/util";
import { SquareSlash } from "lucide-react";
import { createContext, type HTMLAttributes } from "react";

/** What the live `/` list says about `name`: `false` when it calls the command a built-in (the box's pill stays accent
 *  even when `BUILTIN_NAMES` lacks it), `undefined` when it has no say. `liveSkillVerdict` (slashcommands.ts) makes one. */
export type CommandKind = (name: string) => boolean | undefined;

/** The live list's verdict, given by the composer to the command node it draws in the box (a Lexical decorator reads it,
 *  so the node's text and JSON never carry it). Outside a composer there is none: the name decides. */
export const CommandKindContext = createContext<CommandKind | null>(null);
export const CommandKindProvider = CommandKindContext.Provider;

export interface CommandBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
    /** the command's name, with or without its slash (the slash is not drawn) */
    name: string;
    /** a skill: `skill` colours and a ✦; otherwise the accent colour and the `/` icon */
    skill: boolean;
    /** the box's selected look: a solid border and a stronger fill */
    selected?: boolean;
}

export function CommandBadge({ name, skill, selected, className, ...rest }: CommandBadgeProps) {
    return (
        <span
            {...rest}
            data-command-badge=""
            data-command-skill={skill ? "true" : "false"}
            className={cn(
                "inline-flex h-5 max-w-[260px] items-center gap-1 rounded-[6px] border px-1.5 text-[12.5px] font-medium leading-none",
                skill ? "text-skill-soft" : "text-accent",
                skill
                    ? selected
                        ? "border-skill bg-skill/12"
                        : "border-skill/30 bg-skill/8"
                    : selected
                      ? "border-accent bg-accent/12"
                      : "border-accent/30 bg-accent/8",
                className
            )}
        >
            {skill ? (
                <span aria-hidden className="shrink-0 text-[11px] text-skill">
                    ✦
                </span>
            ) : (
                <SquareSlash size={12} strokeWidth={2} aria-hidden className="shrink-0" />
            )}
            <span className="min-w-0 truncate">{name.startsWith("/") ? name.slice(1) : name}</span>
        </span>
    );
}
