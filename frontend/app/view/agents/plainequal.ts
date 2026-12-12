// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/** Pure: whether two plain values (JSON-like: primitives, arrays, plain objects) hold the same data. A store uses it to
 *  keep the old object when a re-read brings the same content, so readers keyed on identity do not render again. */
export function samePlain(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
        return true;
    }
    if (a == null || b == null || typeof a !== "object" || typeof b !== "object") {
        return false;
    }
    if (Array.isArray(a) !== Array.isArray(b)) {
        return false;
    }
    if (Array.isArray(a)) {
        const bb = b as unknown[];
        if (a.length !== bb.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (!samePlain(a[i], bb[i])) {
                return false;
            }
        }
        return true;
    }
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const ak = Object.keys(ao);
    if (ak.length !== Object.keys(bo).length) {
        return false;
    }
    for (const k of ak) {
        if (!Object.prototype.hasOwnProperty.call(bo, k) || !samePlain(ao[k], bo[k])) {
            return false;
        }
    }
    return true;
}
