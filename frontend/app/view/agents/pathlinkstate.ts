// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which file link in Chat was opened last. A link that shows at rest (`PathLink` with `showAtRest`) wears a dotted
// underline; the one whose path was opened last turns solid accent, so the person sees where they just went.

import { atom, type PrimitiveAtom } from "jotai";

// the path the person opened last from any path link, as written in the link; null before the first open
export const lastOpenedPathAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

export type LinkLook = "rest" | "opened";

export function linkLook(path: string, last: string | null): LinkLook {
    return last != null && path === last ? "opened" : "rest";
}
