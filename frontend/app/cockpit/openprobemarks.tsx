// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The shell's two marks for a surface switch (openprobe.ts). The first renders before everything else in the shell, so
// its layout effect runs first in the switch's commit and the style and layout it forces are the new DOM's own; the
// last renders after the surfaces, so its effects run after theirs.

import { getApi } from "@/app/store/global";
import { useEffect, useLayoutEffect } from "react";
import { forceOpenLayout, markOpenCommitted, markOpenEffects } from "./openprobe";

const log = (line: string) => getApi().sendLog(line);

export function OpenProbeFirst({ surface }: { surface: string }) {
    useLayoutEffect(() => {
        forceOpenLayout();
    }, [surface]);
    return null;
}

export function OpenProbeLast({ surface }: { surface: string }) {
    useLayoutEffect(() => {
        markOpenCommitted();
    }, [surface]);
    useEffect(() => {
        markOpenEffects(log);
    }, [surface]);
    return null;
}
