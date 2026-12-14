// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// DEV-ONLY runtime roster source. When public/cockpit-fixtures/active.json exists
// (written by scripts/gen-cockpit-fixtures.mjs, Vite's publicDir served at "/"), the cockpit uses it
// instead of the live roster. Reload the
// dev app to pick up a newly-written fixture. Never active in a production build: the only caller
// gates on import.meta.env.DEV, so this module tree-shakes out.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { setFixtureRoster } from "./agentcontrollerstore";
import type { AgentVM } from "./agentsviewmodel";
import { liveAgentsAtom, rosterSeededAtom } from "./liveagents";

const FIXTURE_URL = "/cockpit-fixtures/active.json";

// null = no fixture loaded -> fall through to the live roster. A non-null array (INCLUDING []) means
// a fixture is active and fully replaces the live roster, so the "empty" scenario renders the empty state.
// Cast to PrimitiveAtom matches the repo convention (see agents.tsx) so globalStore.set typechecks.
export const devMockAgentsAtom = atom<AgentVM[] | null>(null) as PrimitiveAtom<AgentVM[] | null>;

export function chooseRoster(devMock: AgentVM[] | null, live: AgentVM[]): AgentVM[] {
    return devMock != null ? devMock : live;
}

export const devRosterAtom: Atom<AgentVM[]> = atom((get) => chooseRoster(get(devMockAgentsAtom), get(liveAgentsAtom)));

// The boot fetch of the fixture has come back: a fixture is in devMockAgentsAtom, or none was served (404, index.html, a
// body that is no roster). Latched: once true it stays true, so a later re-read (window.__reloadDevMockRoster) never closes
// the gate again.
const devMockSettledAtom = atom(false) as PrimitiveAtom<boolean>;

// Whether devRosterAtom is the roster the page keeps. A reader that acts on the roster as a whole, as one that prunes
// what no agent on it holds, waits for this and not for rosterSeededAtom alone: between the roster seeding and the
// fixture landing, devRosterAtom is still the live roster (empty in the verify app, the person's own agents in their
// dev app), and reading it then would take every item the fixture holds for gone. Once it is true, devRosterAtom is
// the roster the page draws from here on. A production build has no fixture and never calls loadDevMockRoster, so
// there it is rosterSeededAtom alone.
export const devRosterReadyAtom: Atom<boolean> = atom(
    (get) => get(rosterSeededAtom) && (!import.meta.env.DEV || get(devMockSettledAtom))
);

// Fetch the active fixture once at boot. Absent file / parse error / SPA fallback -> leave the atom
// null (live path). Safe to call unconditionally in dev; it no-ops when no fixture is present. Either way the fetch is
// marked settled on the way out (devRosterReadyAtom).
export async function loadDevMockRoster(): Promise<void> {
    try {
        const res = await fetch(FIXTURE_URL, { cache: "no-store" });
        if (!res.ok) {
            return;
        }
        const data = await res.json();
        if (Array.isArray(data)) {
            globalStore.set(devMockAgentsAtom, data as AgentVM[]);
            // the fixture's blocks are made up: a start that finds none is not the agent failing
            setFixtureRoster(true);
        }
    } catch {
        // no fixture served (or the dev server returned index.html) -> stay on the live roster
    } finally {
        globalStore.set(devMockSettledAtom, true);
    }
}

// A scenario that rewrites the fixture mid-run (a Doc review's next round, an ask cleared) re-reads it without a
// page reload, which would drop the session state under test.
if (import.meta.env.DEV && typeof window !== "undefined") {
    window.__reloadDevMockRoster = loadDevMockRoster;
}

declare global {
    interface Window {
        __reloadDevMockRoster?: () => Promise<void>;
    }
}
