// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The nav rail's "Show labels" choice (localStorage navrail.labels), switched from the rail's right-click menu or
// Settings → Appearance → Nav rail. On (the default) is the rail as it always was: a label under each icon, dropped by
// itself on a narrow window. Off draws icons only at every width (navrailwidth.ts navRailNarrow).

import type { PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";

export const DEFAULT_NAV_RAIL_LABELS = true;

// read on init, so a rail with labels off starts at 56px instead of drawing one frame at 78px
export const navRailLabelsAtom = atomWithStorage("navrail.labels", DEFAULT_NAV_RAIL_LABELS, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;
