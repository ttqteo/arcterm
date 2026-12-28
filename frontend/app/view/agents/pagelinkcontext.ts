// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Opens a localhost link in the agent's Page tab. Only Chat provides it (chatpane.tsx): with none, a link opens the
// browser.

import { createContext } from "react";

export const PageLinkContext = createContext<((url: string) => void) | null>(null);
