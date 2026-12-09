// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whether Sidecar's wall is open and showing, as its bridge (sidecarbridge.tsx) learns it from the page: what the main
// window draws for it (the agent cards' diff pills) is still on a screen while the main window is minimized.

import { atom, type PrimitiveAtom } from "jotai";

export const sidecarShownAtom = atom(false) as PrimitiveAtom<boolean>;
