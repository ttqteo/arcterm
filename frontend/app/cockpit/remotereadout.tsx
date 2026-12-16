// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Remote mode's status feed. Nothing draws it at rest: Settings > Remote shows off, starting and on, and the one
// state that needs the person (down) is the app bar's warning chip (compactalert.ts).

import { loadRemoteStatus, subscribeRemoteStatus } from "@/app/view/agents/remotestore";
import { fireAndForget } from "@/util/util";
import { useEffect } from "react";

// mounted once in the cockpit root, so the status stays live for Settings > Remote and the warning chip
export function RemoteStatusPoller() {
    useEffect(() => {
        const unsub = subscribeRemoteStatus();
        fireAndForget(loadRemoteStatus);
        return unsub;
    }, []);
    return null;
}
