// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A pure path helper, apart from agentsidebarmodel.ts (whose imports reach jotai, the store and RPC) so the Chat model
// and the phone's bundle can use it without them; agentsidebarmodel.ts re-exports it.

// a path compared without case, separator or trailing separator
export function normPath(p: string): string {
    return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
