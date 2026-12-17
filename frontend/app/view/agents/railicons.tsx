// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Lucide glyphs for collapsible rail section strips (Agent details + Channels).

import {
    Activity,
    BarChart3,
    Bell,
    Coins,
    Diamond,
    FileDiff,
    Folder,
    GitBranch,
    Info,
    LayoutTemplate,
    Paperclip,
    Server,
    Settings,
    Users,
    Wrench,
} from "lucide-react";
import type { ReactNode } from "react";

const iconProps = { size: 20, strokeWidth: 1.8 } as const;

export const RAIL_ICON: Record<string, ReactNode> = {
    info: <Info {...iconProps} />,
    context: <BarChart3 {...iconProps} />,
    subagents: <GitBranch {...iconProps} />,
    tools: <Wrench {...iconProps} />,
    // the diff glyph the details rail's count strip uses for Files changed, so the count and its section match
    files: <FileDiff {...iconProps} />,
    usage: <Coins {...iconProps} />,
    autonomy: <Diamond {...iconProps} />,
    gear: <Settings {...iconProps} />,
    fleet: <Users {...iconProps} />,
    bell: <Bell {...iconProps} />,
    // the pulse the count strip uses for Background tasks (agentrailpanel.tsx), so the count and its section match
    bgtasks: <Activity {...iconProps} />,
    folder: <Folder {...iconProps} />,
    artifacts: <LayoutTemplate {...iconProps} />,
    attach: <Paperclip {...iconProps} />,
    server: <Server {...iconProps} />,
};
