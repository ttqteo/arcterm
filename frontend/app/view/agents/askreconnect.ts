// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

/** Pure: the ask a block shows once the socket is back and its retained last agent:ask event was read. An ask raised
 *  or cleared while the socket was down never arrives as an event, so the server's last word stands, unless a live
 *  event newer than it already landed. No retained event leaves the atom as it is. */
export function askAfterReconnect(
    current: AgentAskData | null,
    retained: AgentAskData | null | undefined
): AgentAskData | null {
    if (retained == null) {
        return current;
    }
    if (current != null && (current.ts ?? 0) > (retained.ts ?? 0)) {
        return current;
    }
    return retained.cleared ? null : retained;
}
