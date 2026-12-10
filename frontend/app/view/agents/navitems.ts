// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { SurfaceKey } from "./agents";

// The nav rail's surfaces and their labels, in a module that imports no component. settingsui.tsx maps them at load:
// had they stayed in navrail.tsx, any import path from navrail back to settingsui (navrail -> servicemenu -> agenttree
// -> ... -> settingsui in 1.18.4) would run that map before the lists exist, and the cockpit would boot to a black
// window on "Cannot access 'ITEMS' before initialization".

// the surfaces used all day, then the tools reached for now and then: the rail's visual order (RAIL_ORDER). Ctrl+1..8
// follow SURFACE_ORDER instead, which moves Study and Library, fifth and sixth here, to the last two chords, so the
// rail's digit hint reads that
export const CORE_ITEMS: { key: SurfaceKey; label: string }[] = [
    { key: "cockpit", label: "Cockpit" },
    { key: "jarvis", label: "Jarvis" },
    { key: "agent", label: "Agent" },
    { key: "usage", label: "Usage" },
    { key: "study", label: "Study" },
    { key: "library", label: "Library" },
];

export const TOOL_ITEMS: { key: SurfaceKey; label: string }[] = [
    { key: "code", label: "Code" },
    { key: "files", label: "Diff" },
];

export const ITEMS = [...CORE_ITEMS, ...TOOL_ITEMS];
