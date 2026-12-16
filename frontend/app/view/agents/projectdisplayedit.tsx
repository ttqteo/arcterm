// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The project switcher's inline editor: the name a project is shown by and the group it is filed under. Neither renames
// the project: its key (shown under the fields) stays what agents, channels and efforts know it by.
//
// Two parts, so the edit grows out of the row: ProjectEditLine takes the row's place at the row's height (the name box,
// Save, Cancel), and ProjectEditFold opens under it on the spring (the group box, the group chips, the key). The draft is
// the switcher's, so the fold still shows it while it folds away.

import { springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { Check, X } from "lucide-react";
import { motion } from "motion/react";
import type { KeyboardEvent } from "react";
import type { SwitcherProject } from "./projectsstore";

export interface ProjectDraft {
    name: string;
    label: string;
    group: string;
    error?: string;
}

// The form a row opens on: the label box empty when the project shows its key, so the key stays the placeholder.
export function draftFor(p: SwitcherProject): ProjectDraft {
    return { name: p.name, label: p.label === p.name ? "" : p.label, group: p.group };
}

const FIELD =
    "w-full min-w-0 select-text rounded-[5px] border border-edge-mid bg-surface px-[6px] py-[3px] text-[12.5px] text-primary placeholder:text-muted focus:border-accent focus:outline-none";

// Enter saves and Esc cancels in either box; the popover around it must not read them too. An IME still composing owns
// its Enter.
export function editKeys(onSave: () => void, onCancel: () => void) {
    return (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing) {
            return;
        }
        if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            onSave();
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
        }
    };
}

export function ProjectEditLine({
    project,
    draft,
    setDraft,
    onSave,
    onCancel,
}: {
    project: SwitcherProject;
    draft: ProjectDraft;
    setDraft: (d: ProjectDraft) => void;
    onSave: () => void;
    onCancel: () => void;
}) {
    return (
        <div data-project-edit={project.name} className="flex items-center gap-1.5 py-[5px] pl-2 pr-2">
            <input
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value, error: undefined })}
                onKeyDown={editKeys(onSave, onCancel)}
                placeholder={project.name}
                aria-label="Display name"
                className={FIELD}
            />
            <button
                type="button"
                title="Save (Enter)"
                onClick={onSave}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-accent-soft hover:bg-accent/15"
            >
                <Check size={13} strokeWidth={2} aria-hidden />
            </button>
            <button
                type="button"
                title="Cancel (Esc)"
                onClick={onCancel}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-muted hover:bg-surface-raised hover:text-primary"
            >
                <X size={13} strokeWidth={1.8} aria-hidden />
            </button>
        </div>
    );
}

export function ProjectEditFold({
    draft,
    setDraft,
    groups,
    onSave,
    onCancel,
}: {
    draft: ProjectDraft;
    setDraft: (d: ProjectDraft) => void;
    groups: string[];
    onSave: () => void;
    onCancel: () => void;
}) {
    const motionProps = usePartMotion(springFoldHeight);
    const others = groups.filter((g) => g !== draft.group.trim());
    return (
        <motion.div {...motionProps} data-project-edit-fold={draft.name}>
            <div className="flex flex-col gap-1.5 pb-2 pl-2 pr-[52px]">
                <input
                    value={draft.group}
                    onChange={(e) => setDraft({ ...draft, group: e.target.value, error: undefined })}
                    onKeyDown={editKeys(onSave, onCancel)}
                    placeholder="Group (none)"
                    aria-label="Group"
                    className={FIELD}
                />
                {others.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                        {others.map((g) => (
                            <button
                                key={g}
                                type="button"
                                data-project-edit-group={g}
                                onClick={() => setDraft({ ...draft, group: g, error: undefined })}
                                title={g}
                                className="max-w-full cursor-pointer truncate rounded-[5px] border border-edge-mid px-1.5 py-[1px] text-[11px] text-muted hover:border-edge-strong hover:text-primary"
                            >
                                {g}
                            </button>
                        ))}
                    </div>
                ) : null}
                {draft.error ? (
                    <span className="text-[10.5px] text-error">{draft.error}</span>
                ) : (
                    <span className="truncate text-[10.5px] text-muted" title={draft.name}>
                        Project key: {draft.name}
                    </span>
                )}
            </div>
        </motion.div>
    );
}
