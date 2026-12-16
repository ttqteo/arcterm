// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Where a click on a pinned app (the nav rail's pin) opens it: in the Agent surface's details rail, on the App tab, beside
// the agent's Chat at the tab's own width (the person's ask, 2026-12-16: the app beside the work, not in place of it).
// Full size on the app surface when no details rail is drawn (a terminal in focus has none), or when it would be the
// app's own terminal's, whose centre already shows its page; the pin's menu also offers full size.

import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue } from "jotai";
import { openRailApp, railShownAtom } from "./agentrailstore";
import { railShows } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import { pinnedAppOwner } from "./railapps";
import { appSurfaceIdAtom, railAppAtom } from "./railappsstore";
import { railVisibleAtom } from "./railstore";
import { servicesAtom, setServiceHidden } from "./servicesstore";

// A click counts as opening the app again: a service the person hid from the Agent tree comes back there.
export function openPinnedApp(model: AgentsViewModel, id: string): void {
    setServiceHidden(id, false);
    const tabId = globalStore.get(servicesAtom)?.find((s) => s.id === id)?.tabid ?? null;
    const owner = pinnedAppOwner(globalStore.get(railShownAtom)?.owner ?? null, tabId);
    if (owner == null) {
        openPinnedAppFull(model, id);
        return;
    }
    globalStore.set(railAppAtom, id);
    openRailApp(owner);
    globalStore.set(model.surfaceAtom, "agent");
}

export function openPinnedAppFull(model: AgentsViewModel, id: string): void {
    setServiceHidden(id, false);
    globalStore.set(appSurfaceIdAtom, id);
    globalStore.set(model.surfaceAtom, "app");
}

/** The pinned app on screen now, for its pin's pressed look: the app surface's, or the details rail's App tab while the
 *  Agent surface shows it. */
export function useShownPinnedApp(model: AgentsViewModel): string | null {
    const surface = useAtomValue(model.surfaceAtom);
    const appId = useAtomValue(appSurfaceIdAtom);
    const railApp = useAtomValue(railAppAtom);
    const shown = useAtomValue(railShownAtom);
    const railVisible = useAtomValue(railVisibleAtom);
    if (surface === "app") {
        return appId;
    }
    if (surface === "agent" && shown != null && railShows(shown, railVisible, shown.owner, "app")) {
        return railApp;
    }
    return null;
}
