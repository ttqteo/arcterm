// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useState, type RefObject } from "react";

// Whether the line-clamped text in `ref` is cut. Measured only while `active` (the clamp on): opened, the text shows in
// full, so the closed measure stands.
export function useClamped(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
    const [clamped, setClamped] = useState(false);
    useLayoutEffect(() => {
        const el = ref.current;
        if (el == null || !active) {
            return;
        }
        const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref, active]);
    return clamped;
}
