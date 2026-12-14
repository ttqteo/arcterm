// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import type { MentionLabel } from "./filementiontokens";

// a pill's label: the folder (muted) gives way first and the name never does, as in PathTail
export function PathLabel({ label, className }: { label: MentionLabel; className?: string }) {
    if (label.folder === "") {
        return <span className={cn("truncate", className)}>{label.name}</span>;
    }
    return (
        <span data-pill-folder={label.folder} className={cn("flex min-w-0", className)}>
            <span className="min-w-0 truncate text-muted">{label.folder}</span>
            <span className="min-w-0 flex-none">{label.name}</span>
        </span>
    );
}
