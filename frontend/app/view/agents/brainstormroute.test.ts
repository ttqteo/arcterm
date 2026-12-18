// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getProcExitAtom } from "./agentcontrollerstore";
import { railBrainstormFocusAtom, railPanelsAtom, railTalkTabAtom } from "./agentrailstore";
import type { BrainstormFile } from "./brainstormmodel";
import {
    brainstormTalks,
    designFocusAtom,
    leaveDesign,
    maybeOpenRailFirst,
    openDesignAt,
    railOpenedPathsAtom,
    showBrainstorm,
} from "./brainstormroute";
import { attachBrainstorm, detachBrainstorm, getBrainstorm, updateBrainstorm } from "./brainstormstore";
import { railVisibleAtom, terminalFullscreenAtom } from "./railstore";
import { pickTalkTab, TALK_TAB_START, talkTabDot, talkTabView } from "./railtalktab";

const agent = { id: "a1", blockId: "b1" };

const file = (over: Partial<BrainstormFile> = {}): BrainstormFile => ({
    v: 1,
    title: "Lag alerts",
    spec: "",
    question: null,
    working: null,
    parts: [],
    history: [],
    done: false,
    check: null,
    run: null,
    ...over,
});

const asking = file({ question: { n: 1, text: "Which way?", part: "a" } });
const designDone = file({ done: true });
const withFile = (f: BrainstormFile | null) => updateBrainstorm("a1", (s) => ({ ...s, file: f }));

describe("the brainstorm door", () => {
    beforeEach(() => {
        attachBrainstorm("a1", { topic: "t", cwd: "/p" }, 0);
        globalStore.set(railVisibleAtom, false);
        globalStore.set(railPanelsAtom, {});
        globalStore.set(railBrainstormFocusAtom, null);
        globalStore.set(railOpenedPathsAtom, new Set());
        globalStore.set(designFocusAtom("a1"), null);
        globalStore.set(terminalFullscreenAtom, false);
        globalStore.set(railTalkTabAtom("a1"), TALK_TAB_START);
    });

    afterEach(() => {
        detachBrainstorm("a1");
        globalStore.set(getProcExitAtom("b1"), undefined);
        globalStore.set(railVisibleAtom, false);
        globalStore.set(railPanelsAtom, {});
        globalStore.set(terminalFullscreenAtom, false);
    });

    describe("brainstormTalks", () => {
        it("is true while the design phase asks a question, false with the design done or no file", () => {
            expect(brainstormTalks(agent)).toBe(false);
            withFile(asking);
            expect(brainstormTalks(agent)).toBe(true);
            withFile(designDone);
            expect(brainstormTalks(agent)).toBe(false);
        });

        it("is false for an agent that exited, and true again for one that only sleeps", () => {
            withFile(asking);
            globalStore.set(getProcExitAtom("b1"), { code: 0, at: 1 });
            expect(brainstormTalks(agent)).toBe(false);
            expect(brainstormTalks({ ...agent, sleeping: { since: 1, freedBytes: 0 } })).toBe(true);
        });

        it("reads a line Arc sent as the agent writing, still the talk phase", () => {
            withFile(asking);
            updateBrainstorm("a1", (s) => ({ ...s, sent: { at: 1, modifiedMs: 1, kind: "answer" } }));
            expect(brainstormTalks(agent)).toBe(true);
        });

        it("is false for an agent with no brainstorm", () => {
            detachBrainstorm("a1");
            expect(brainstormTalks(agent)).toBe(false);
        });
    });

    describe("showBrainstorm", () => {
        it("during a question opens the rail on the Brainstorm tab with the focus, and leaves the center alone", () => {
            withFile(asking);
            showBrainstorm(agent);
            expect(getBrainstorm("a1")?.mode).toBe("terminal");
            expect(globalStore.get(railVisibleAtom)).toBe(true);
            expect(globalStore.get(railPanelsAtom)["a1"]?.tab).toBe("brainstorm");
            expect(globalStore.get(railBrainstormFocusAtom)).toBe("a1");
        });

        it("during a question shows the tab's Question view, clearing its dot, whichever view it was left on", () => {
            withFile(asking);
            const path = getBrainstorm("a1")!.path;
            // left on Boards with question 1 open, and question 2 came: the dot is up
            globalStore.set(railTalkTabAtom("a1"), pickTalkTab(TALK_TAB_START, path, "boards", 1));
            expect(talkTabDot(globalStore.get(railTalkTabAtom("a1")), path, 2)).toBe(true);
            showBrainstorm(agent);
            const st = globalStore.get(railTalkTabAtom("a1"));
            expect(talkTabView(st, path)).toBe("question");
            expect(talkTabDot(st, path, 2)).toBe(false);
        });

        it("with the design done puts the brainstorm in the center", () => {
            withFile(designDone);
            showBrainstorm(agent);
            expect(getBrainstorm("a1")?.mode).toBe("brainstorm");
            expect(globalStore.get(railVisibleAtom)).toBe(false);
            expect(globalStore.get(railBrainstormFocusAtom)).toBeNull();
        });

        it("with a check in the file puts the brainstorm in the center", () => {
            withFile(file({ question: asking.question, check: { yours: [], calls: [], answered: [] } }));
            showBrainstorm(agent);
            expect(getBrainstorm("a1")?.mode).toBe("brainstorm");
            expect(globalStore.get(railBrainstormFocusAtom)).toBeNull();
        });

        it("during a question turns terminal fullscreen off, which hides the rail, and opens the tab", () => {
            withFile(asking);
            globalStore.set(terminalFullscreenAtom, true);
            showBrainstorm(agent);
            expect(globalStore.get(terminalFullscreenAtom)).toBe(false);
            expect(globalStore.get(railVisibleAtom)).toBe(true);
            expect(globalStore.get(railPanelsAtom)["a1"]?.tab).toBe("brainstorm");
            expect(globalStore.get(railBrainstormFocusAtom)).toBe("a1");
        });

        it("outside the talk phase leaves terminal fullscreen as it was", () => {
            withFile(designDone);
            globalStore.set(terminalFullscreenAtom, true);
            showBrainstorm(agent);
            expect(globalStore.get(terminalFullscreenAtom)).toBe(true);
            expect(getBrainstorm("a1")?.mode).toBe("brainstorm");

            globalStore.set(terminalFullscreenAtom, false);
            showBrainstorm(agent);
            expect(globalStore.get(terminalFullscreenAtom)).toBe(false);
        });
    });

    describe("openDesignAt", () => {
        it("puts the brainstorm in the center and bumps the nonce with the rows to open", () => {
            withFile(asking);
            openDesignAt("a1", ["layout", "copy"]);
            expect(getBrainstorm("a1")?.mode).toBe("brainstorm");
            expect(globalStore.get(designFocusAtom("a1"))).toEqual({ ids: ["layout", "copy"], nonce: 1 });
            openDesignAt("a1", ["layout", "copy"]);
            expect(globalStore.get(designFocusAtom("a1"))?.nonce).toBe(2);
        });

        it("carries the board a chip asked for", () => {
            withFile(asking);
            openDesignAt("a1", [], "B.dc.html");
            expect(globalStore.get(designFocusAtom("a1"))).toEqual({ ids: [], board: "B.dc.html", nonce: 1 });
            expect(getBrainstorm("a1")?.mode).toBe("brainstorm");
        });

        it("keeps each agent's focus apart", () => {
            withFile(asking);
            openDesignAt("a1", ["x"]);
            expect(globalStore.get(designFocusAtom("a2"))).toBeNull();
        });
    });

    describe("leaveDesign", () => {
        it("returns the center to Chat or the terminal and closes the design opened over the question", () => {
            withFile(asking);
            openDesignAt("a1", []);
            updateBrainstorm("a1", (s) => ({ ...s, designOpen: true }));
            leaveDesign("a1");
            expect(getBrainstorm("a1")?.mode).toBe("terminal");
            expect(getBrainstorm("a1")?.designOpen).toBe(false);
        });

        it("drops an ask the design never took, so it does not replay the next time the design mounts", () => {
            withFile(asking);
            openDesignAt("a1", ["layout"], "B.dc.html");
            expect(globalStore.get(designFocusAtom("a1"))?.nonce).toBe(1);
            leaveDesign("a1");
            expect(globalStore.get(designFocusAtom("a1"))).toBeNull();
        });
    });

    describe("maybeOpenRailFirst", () => {
        it("opens the rail on Brainstorm once per brainstorm path, without the focus", () => {
            withFile(asking);
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            expect(globalStore.get(railVisibleAtom)).toBe(true);
            expect(globalStore.get(railPanelsAtom)["a1"]?.tab).toBe("brainstorm");
            expect(globalStore.get(railBrainstormFocusAtom)).toBeNull();
            expect(globalStore.get(railOpenedPathsAtom).has(getBrainstorm("a1")!.path)).toBe(true);

            // the person closes the rail and picks another tab: the same brainstorm does not open it again
            globalStore.set(railVisibleAtom, false);
            expect(maybeOpenRailFirst(agent, true)).toBe(false);
            expect(globalStore.get(railVisibleAtom)).toBe(false);
        });

        it("never opens while the Agent surface is hidden, and keeps the brainstorm pending for the next focus", () => {
            withFile(asking);
            expect(maybeOpenRailFirst(agent, false)).toBe(false);
            expect(globalStore.get(railVisibleAtom)).toBe(false);
            expect(globalStore.get(railOpenedPathsAtom).size).toBe(0);
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
        });

        it("opens nothing outside the talk phase or with no question", () => {
            withFile(designDone);
            expect(maybeOpenRailFirst(agent, true)).toBe(false);
            withFile(file({ working: "Writing" }));
            expect(maybeOpenRailFirst(agent, true)).toBe(false);
            expect(globalStore.get(railVisibleAtom)).toBe(false);
        });

        it("opens again for a new brainstorm path", () => {
            withFile(asking);
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            globalStore.set(railVisibleAtom, false);
            detachBrainstorm("a1");
            attachBrainstorm("a1", { topic: "other", cwd: "/p" }, 0);
            withFile(asking);
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            expect(globalStore.get(railVisibleAtom)).toBe(true);
            expect(globalStore.get(railOpenedPathsAtom).size).toBe(2);
        });

        it("does nothing for an agent with no brainstorm", () => {
            detachBrainstorm("a1");
            expect(maybeOpenRailFirst(agent, true)).toBe(false);
        });

        it("shows the Question view of a tab left on Decided", () => {
            withFile(asking);
            const path = getBrainstorm("a1")!.path;
            globalStore.set(railTalkTabAtom("a1"), pickTalkTab(TALK_TAB_START, path, "decided", 1));
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            expect(talkTabView(globalStore.get(railTalkTabAtom("a1")), path)).toBe("question");
        });

        it("never takes the screen from the person: terminal fullscreen stays as it was", () => {
            withFile(asking);
            globalStore.set(terminalFullscreenAtom, true);
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            expect(globalStore.get(terminalFullscreenAtom)).toBe(true);

            globalStore.set(terminalFullscreenAtom, false);
            globalStore.set(railOpenedPathsAtom, new Set());
            expect(maybeOpenRailFirst(agent, true)).toBe(true);
            expect(globalStore.get(terminalFullscreenAtom)).toBe(false);
        });
    });
});
