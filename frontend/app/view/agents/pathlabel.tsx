// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import type { MentionLabel } from "./filementiontokens";

// a pill's label. A folder is shown only for a path outside the agent's folders, and it is what says so: it stays
// (muted, capped, and cut itself only when it is long), and a long name is cut instead. A name that never gave way
// pushed the folder to nothing and ran past the pill's edge.
export function PathLabel({ label, className }: { label: MentionLabel; className?: string }) {
    if (label.folder === "") {
        return <span className={cn("truncate", className)}>{label.name}</span>;
    }
    return (
        <span data-pill-folder={label.folder} className={cn("flex min-w-0", className)}>
            <span className="max-w-[120px] shrink-0 truncate text-muted">{label.folder}</span>
            <span className="min-w-0 truncate">{label.name}</span>
        </span>
    );
}
