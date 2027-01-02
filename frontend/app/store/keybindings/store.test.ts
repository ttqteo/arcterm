// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { escapeMenusOpenAtom } from "@/app/hook/useEscapeClose";
import { registerModal } from "@/app/modals/modalstack";
import { globalStore } from "@/app/store/jotaiStore";
import { centerModeAtom } from "@/app/view/agents/agentcenter";
import { getProcExitAtom } from "@/app/view/agents/agentcontrollerstore";
import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { setAgentView } from "@/app/view/agents/agentview";
import {
    attachBrainstorm,
    brainstormAtom,
    detachBrainstorm,
    openBrainstormDesign,
    updateBrainstorm,
} from "@/app/view/agents/brainstormstore";
import { canvasGalleryAtom } from "@/app/view/agents/canvasgallerystore";
import {
    attachCanvas,
    canvasStateAtom,
    detachCanvas,
    setCanvasMode,
    setMarking,
    updateCanvas,
} from "@/app/view/agents/canvasstore";
import { setFocusReadOn } from "@/app/view/agents/chatfocusreadstore";
import { chatInCentreAtom, chatSpotlightOnAtom, setSpotlightOn } from "@/app/view/agents/chatspotlightstore";
import { councilChatNavAtom } from "@/app/view/agents/councilchatnav";
import { diffScopeAtom } from "@/app/view/agents/diffscopeatom";
import { docReviewStateAtom, setGeneralNote, syncDocReview } from "@/app/view/agents/docreviewstore";
import { historyFiltersAtom } from "@/app/view/agents/githistorystore";
import { NO_FILTERS } from "@/app/view/agents/historyquery";
import { renamingRowAtom } from "@/app/view/agents/rowrenameatom";
import { usageLensAtom, usageWorkItemAtom, usageWorkScopeAtom } from "@/app/view/agents/usagestore";
import { codeTreeFocusedAtom } from "@/app/view/code/codestore";
import { autonomyPanelOpenAtom } from "@/app/view/jarvis/autonomyladder";
import { initiativeSheetAtom, initiativeSheetOpenAtom } from "@/app/view/jarvis/initiativesheetstore";
import { briefSheetOpenAtom } from "@/app/view/jarvis/jarvisstore";
import { activeSubjectAtom } from "@/app/view/jarvis/jarvissubjectstore";
import { petPeekOpenAtom } from "@/app/view/jarvis/petstore";
import { libraryConvViewAtom, libraryTabAtom } from "@/app/view/library/librarystore";
import { atom, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import {
    buildAgentBindings,
    buildChannelsAskBindings,
    buildCockpitBindings,
    buildCodeBindings,
    buildCouncilBindings,
    buildCouncilTabBindings,
    buildFilesBindings,
    buildGlobalBindings,
    buildInitiativeSheetBindings,
    buildJarvisBindings,
    buildLibraryBindings,
    buildListNavBindings,
    buildMemoryBindings,
    buildUsageBindings,
} from "./bindings";
import { listNavAtom } from "./listnav";
import { bindingsAtom, registerBindings, unregisterBindings } from "./store";
import type { Binding, KeyContext, SurfaceKey } from "./types";
import { PREDICATE_ATOMS } from "./whenstate";

// the canvas guards read the focused agent id from the model
function stubModel(focusId?: string): any {
    return {
        focusIdAtom: atom<string | undefined>(focusId) as PrimitiveAtom<string | undefined>,
        agentsAtom: atom([]),
    };
}

// where Agent → Canvas gallery is: a view, and the topic folder it has open
const OPEN_DIR = "/p/.superpowers/design/t";
function inGallery(view: "grid" | "viewer" | "cleanup" | "scan", dir: string | null = null) {
    globalStore.set(canvasGalleryAtom, { view, dir, board: 0, query: "", cursor: 0 });
}

// a1 focused with a ready two-board canvas, in terminal mode; callers move it into canvas/marking
function withCanvas(): any {
    attachCanvas("a1", { topic: "t", dir: "/p/.superpowers/design/t", projectDir: "/p" });
    updateCanvas("a1", (s) => ({
        ...s,
        status: "ready",
        boards: [
            { name: "Main.dc.html", x: 0, y: 0, w: 1440, h: 900 },
            { name: "States.dc.html", x: 0, y: 0, w: 1440, h: 900 },
        ],
    }));
    return stubModel("a1");
}

const docAsk = (path: string) => ({
    askId: `doc:${path}`,
    questions: [
        {
            header: "Doc review",
            question: `${path}\n- §3.2: rewritten`,
            options: [{ label: "Approve" }, { label: "Request changes" }],
        },
    ],
});

function b(id: string, keys = "j"): Binding {
    return { id, keys, group: "g", label: id, run: () => {} };
}

// A representative sample of contexts the dispatcher can be in.
const SURFACES: SurfaceKey[] = [
    "cockpit",
    "agent",
    "jarvis",
    "files",
    "usage",
    "code",
    "library",
    "setup",
    "settings",
    "app",
];
function contexts(): KeyContext[] {
    const out: KeyContext[] = [];
    for (const surface of SURFACES) {
        for (const editable of [false, true]) {
            for (const modalOpen of [false, true]) {
                // leader: "g" is a real posture now — the alias chord (matcher.ts LEADER_ALIASES) opens
                // the tree from a focused text field, and the leader-aware `navigate` guard activates
                // bindings that are dormant at rest. Without this axis the invariant would pass
                // vacuously for every key the leader newly exposes.
                for (const leader of [null, "g"]) {
                    out.push({ surface, editable, modalOpen, leader });
                }
            }
        }
    }
    return out;
}

function assertNoConflicts(bindings: Binding[]) {
    for (const ctx of contexts()) {
        const active = bindings.filter((b) => (b.when ? b.when(ctx) : true));
        const seen = new Map<string, string>();
        for (const b of active) {
            // a binding with no chord is reached by name (the palette, a Try it) and no keypress matches it (matcher.ts):
            // two of them share no key
            if (b.keys === "") {
                continue;
            }
            const prev = seen.get(b.keys);
            if (prev != null) {
                throw new Error(
                    `key conflict "${b.keys}" between "${prev}" and "${b.id}" in surface=${ctx.surface} editable=${ctx.editable} modalOpen=${ctx.modalOpen} leader=${ctx.leader}`
                );
            }
            seen.set(b.keys, b.id);
        }
    }
}

describe("keybindings store", () => {
    it("registers and unregisters bindings by identity", () => {
        const arr = [b("a"), b("b")];
        registerBindings(arr);
        expect(globalStore.get(bindingsAtom)).toEqual(expect.arrayContaining(arr));
        unregisterBindings(arr);
        for (const binding of arr) {
            expect(globalStore.get(bindingsAtom)).not.toContain(binding);
        }
    });

    it("keeps other registrations intact when one unregisters", () => {
        const g1 = [b("g1")];
        const g2 = [b("g2")];
        registerBindings(g1);
        registerBindings(g2);
        unregisterBindings(g1);
        const now = globalStore.get(bindingsAtom);
        expect(now).toContain(g2[0]);
        expect(now).not.toContain(g1[0]);
        unregisterBindings(g2);
    });
});

describe("keybinding conflict invariant", () => {
    it("has no two active-in-same-context bindings sharing keys", () => {
        // A stub model is enough: bindings only read atoms at run(), not at build().
        const model = { ...stubModel(), surfaceAtom: {}, paletteOpenAtom: {}, launcherAtom: {} };
        expect(() => assertNoConflicts(buildGlobalBindings(model))).not.toThrow();
    });

    it("global + agent-surface bindings do not conflict", () => {
        const model = stubModel();
        expect(() => assertNoConflicts([...buildGlobalBindings(model), ...buildAgentBindings(model)])).not.toThrow();
    });

    // j, k and the arrows also move a list-nav cursor, which the Setup surface never sets
    it("global + list-nav + memory-tab bindings do not conflict", () => {
        const model = { ...stubModel(), surfaceAtom: {}, paletteOpenAtom: {}, launcherAtom: {} };
        globalStore.set(listNavAtom, null);
        expect(() =>
            assertNoConflicts([...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildMemoryBindings()])
        ).not.toThrow();
    });

    // c, m, [ and ] each carry two meanings on the agent surface, split by the canvas's state
    it("global + list-nav + agent bindings do not conflict in any canvas state", () => {
        const model = withCanvas();
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        try {
            expect(() => assertNoConflicts(all)).not.toThrow();
            setCanvasMode("a1", "canvas", 1);
            expect(() => assertNoConflicts(all)).not.toThrow();
            setMarking("a1", true);
            expect(() => assertNoConflicts(all)).not.toThrow();
        } finally {
            detachCanvas("a1");
        }
    });

    // Focus read on for the agent in focus, its Chat on screen and the DOM focus outside the conversation (a click on the
    // tree, the header or the Wake box): the first Escape turns focus read off, and agent:back stands down for it
    it("Escape turns focus read off wherever the focus is while the agent in focus shows its Chat", () => {
        const model = stubModel("a1");
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        const visible = { checkVisibility: () => true, focus: () => {} };
        vi.stubGlobal("CSS", { escape: (v: string) => v });
        vi.stubGlobal("document", {
            activeElement: null,
            querySelector: (sel: string) => (sel.includes("data-agent-chat") ? visible : null),
        });
        const escapes = (ctx: KeyContext) =>
            all.filter((b) => b.keys === "Escape" && (b.when ? b.when(ctx) : true)).map((b) => b.id);
        const at: KeyContext = { surface: "agent", editable: false, modalOpen: false, leader: null };
        try {
            expect(escapes(at)).not.toContain("agent:focus-read-off");
            setFocusReadOn("a1", true);
            expect(escapes(at)).toEqual(["agent:focus-read-off"]);
            // an input, the chat box or the terminal keeps its own Escape
            expect(escapes({ ...at, editable: true })).not.toContain("agent:focus-read-off");
            expect(() => assertNoConflicts(all)).not.toThrow();
            all.find((b) => b.id === "agent:focus-read-off")!.run(at);
            expect(escapes(at)).toEqual(["agent:back"]);
        } finally {
            setFocusReadOn("a1", false);
            vi.unstubAllGlobals();
        }
    });

    // Chat spotlight's key: with a Chat in the centre it is the switch, with none it passes, and from another surface it
    // only ever turns on, and opens Agent
    it("Alt+Shift+R switches Chat spotlight where a Chat shows, and opens Agent with it on from elsewhere", () => {
        const surfaceAtom = atom("agent") as PrimitiveAtom<string>;
        const all = buildGlobalBindings({ ...stubModel("a1"), surfaceAtom });
        const key = all.find((b) => b.id === "chat-spotlight")!;
        const at: KeyContext = { surface: "agent", editable: true, modalOpen: false, leader: null };
        const on = () => globalStore.get(chatSpotlightOnAtom);
        try {
            expect(key.keys).toBe("Alt:Shift:r");
            expect(key.when?.(at) ?? true).toBe(true);
            expect(key.when?.({ ...at, modalOpen: true }) ?? true).toBe(false);
            expect(key.run(at)).toBe(false);
            expect(on()).toBe(false);
            globalStore.set(chatInCentreAtom, true);
            expect(key.run(at)).not.toBe(false);
            expect(on()).toBe(true);
            key.run(at);
            expect(on()).toBe(false);
            for (let press = 0; press < 2; press++) {
                globalStore.set(surfaceAtom, "jarvis");
                key.run({ ...at, surface: "jarvis" });
                expect(on()).toBe(true);
                expect(globalStore.get(surfaceAtom)).toBe("agent");
            }
        } finally {
            globalStore.set(chatInCentreAtom, false);
            setSpotlightOn(false);
        }
    });

    // r, c, [, ] and Ctrl+Enter change hands again in review mode, with a canvas beside it or not, and Ctrl+Enter
    // once more when there is something to send
    it("global + list-nav + agent bindings do not conflict in any review state", () => {
        const model = withCanvas();
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        try {
            for (const path of ["/r/paper/main.tex", "/r/notes/n.md"]) {
                syncDocReview("a1", docAsk(path));
                expect(() => assertNoConflicts(all)).not.toThrow();
                setAgentView("a1", "review", 1);
                expect(() => assertNoConflicts(all)).not.toThrow();
                setGeneralNote("a1", "tighten §3");
                expect(() => assertNoConflicts(all)).not.toThrow();
                setAgentView("a1", "canvas", 2);
                setMarking("a1", true);
                expect(() => assertNoConflicts(all)).not.toThrow();
                syncDocReview("a1", undefined);
                setAgentView("a1", "terminal", 3);
            }
        } finally {
            syncDocReview("a1", undefined);
            detachCanvas("a1");
        }
    });

    // an agent with a brainstorm never shows its canvas, so b takes over and c stands down
    it("the two b bindings never both match, and every surface's bindings stay conflict-free with a brainstorm", () => {
        const model = withCanvas();
        attachBrainstorm("a1", { topic: "bs", cwd: "/p" }, 0);
        globalStore.set(listNavAtom, null);
        const askRef = { current: { id: "w1", state: "asking" } as AgentVM };
        const all = [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildChannelsAskBindings(model, askRef),
            ...buildJarvisBindings(model),
            ...buildInitiativeSheetBindings({}),
            ...buildCockpitBindings(),
            ...buildAgentBindings(model),
            ...buildFilesBindings(),
            ...buildCodeBindings(),
            ...buildCouncilBindings(),
            ...buildMemoryBindings(),
        ];
        const open = all.find((x) => x.id === "agent:brainstorm-open")!;
        const close = all.find((x) => x.id === "agent:brainstorm-close")!;
        const live = (id: string, ctx: KeyContext) => all.find((x) => x.id === id)!.when!(ctx);
        const agentCtx: KeyContext = { surface: "agent", editable: false, modalOpen: false, leader: null };
        try {
            expect(open.keys).toBe("b");
            expect(close.keys).toBe("b");
            for (const mode of ["terminal", "brainstorm"] as const) {
                setAgentView("a1", mode, 1);
                for (const ctx of contexts()) {
                    expect(open.when!(ctx) && close.when!(ctx)).toBe(false);
                }
                expect(() => assertNoConflicts(all)).not.toThrow();
                expect(live("agent:canvas-open", agentCtx)).toBe(false);
            }
            setAgentView("a1", "terminal", 2);
            expect(open.when!(agentCtx)).toBe(true);
            expect(live("agent:toggle-rail", agentCtx)).toBe(true);
            setAgentView("a1", "brainstorm", 3);
            expect(close.when!(agentCtx)).toBe(true);
            // brainstorm mode stands down what canvas mode does: the rail, fullscreen and Escape
            expect(live("agent:toggle-rail", agentCtx)).toBe(false);
            expect(live("agent:fullscreen", agentCtx)).toBe(false);
            expect(live("agent:back", agentCtx)).toBe(false);
            // the canvas's own c stays down even when the canvas was left in canvas mode
            setCanvasMode("a1", "canvas", 4);
            expect(live("agent:canvas-close", agentCtx)).toBe(false);
            expect(() => assertNoConflicts(all)).not.toThrow();
            detachBrainstorm("a1");
            expect(open.when!(agentCtx) || close.when!(agentCtx)).toBe(false);
        } finally {
            detachBrainstorm("a1");
            detachCanvas("a1");
        }
    });

    // b backgrounds an agent on the Cockpit (cockpit:background) and shows its brainstorm on the Agent surface; they
    // are told apart by the surface, so no context has both live
    it("the Cockpit's b and the brainstorm's b are never live in the same context", () => {
        const model = withCanvas();
        attachBrainstorm("a1", { topic: "bs", cwd: "/p" }, 0);
        const all = [...buildCockpitBindings(), ...buildAgentBindings(model)];
        const background = all.find((x) => x.id === "cockpit:background")!;
        const brainstormKeys = all.filter((x) => x.id === "agent:brainstorm-open" || x.id === "agent:brainstorm-close");
        try {
            expect(background.keys).toBe("b");
            for (const mode of ["terminal", "brainstorm"] as const) {
                setAgentView("a1", mode, 1);
                for (const ctx of contexts()) {
                    for (const bs of brainstormKeys) {
                        expect(background.when!(ctx) && bs.when!(ctx)).toBe(false);
                    }
                }
            }
            // each is live on its own surface
            setAgentView("a1", "terminal", 2);
            expect(background.when!({ surface: "cockpit", editable: false, modalOpen: false, leader: null })).toBe(
                true
            );
            expect(
                brainstormKeys.some((x) =>
                    x.when!({ surface: "cockpit", editable: false, modalOpen: false, leader: null })
                )
            ).toBe(false);
            expect(
                brainstormKeys.find((x) => x.id === "agent:brainstorm-open")!.when!({
                    surface: "agent",
                    editable: false,
                    modalOpen: false,
                    leader: null,
                })
            ).toBe(true);
        } finally {
            detachBrainstorm("a1");
            detachCanvas("a1");
        }
    });

    // r, c, b, [ and ] change hands with the brainstorm beside a review: showing one puts the other back
    it("global + list-nav + agent bindings do not conflict with a brainstorm and a review on one agent", () => {
        const model = withCanvas();
        attachBrainstorm("a1", { topic: "bs", cwd: "/p" }, 0);
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        try {
            syncDocReview("a1", docAsk("/r/notes/n.md"));
            for (const view of ["brainstorm", "review", "brainstorm", "terminal"] as const) {
                setAgentView("a1", view, 1);
                expect(() => assertNoConflicts(all)).not.toThrow();
            }
            setAgentView("a1", "brainstorm", 2);
            setAgentView("a1", "review", 3);
            expect(globalStore.get(brainstormAtom("a1"))!.mode).toBe("terminal");
            setAgentView("a1", "brainstorm", 4);
            expect(globalStore.get(docReviewStateAtom("a1"))!.mode).toBe("terminal");
        } finally {
            syncDocReview("a1", undefined);
            detachBrainstorm("a1");
            detachCanvas("a1");
        }
    });

    // a question's options take a-d while the center draws them (the builder check's main area; the design phase's question
    // is the rail tab's), b among them, so b back to the terminal stands down
    it("the option letters pick while the check's question shows them, and b picks B instead of leaving", () => {
        const model = withCanvas();
        attachBrainstorm("a1", { topic: "bs", cwd: "/p" }, 0);
        globalStore.set(listNavAtom, null);
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        const live = (id: string) => all.find((x) => x.id === id)!.when!(agentCtx);
        const agentCtx: KeyContext = { surface: "agent", editable: false, modalOpen: false, leader: null };
        const ask = (labels: string[], withCheck = true) =>
            updateBrainstorm("a1", (s) => ({
                ...s,
                file: {
                    v: 1,
                    title: "T",
                    spec: "",
                    question: { n: 1, text: "Q", part: "p", options: labels.map((label) => ({ label, detail: "" })) },
                    working: null,
                    parts: [],
                    history: [],
                    done: false,
                    check: withCheck ? { yours: [], calls: [], answered: [] } : null,
                    run: null,
                } as any,
            }));
        try {
            setAgentView("a1", "brainstorm", 1);
            ask(["A", "B", "C"]);
            expect(["a", "b", "c", "d"].map((k) => live(`agent:brainstorm-option-${k}`))).toEqual([
                true,
                true,
                true,
                false,
            ]);
            expect(live("agent:brainstorm-close")).toBe(false);
            expect(() => assertNoConflicts(all)).not.toThrow();
            // while b picks B, the chord still leaves, and from the terminal it comes back
            const chord = all.find((x) => x.id === "agent:view-chord")!;
            chord.run(agentCtx);
            expect(globalStore.get(brainstormAtom("a1"))!.mode).toBe("terminal");
            expect(chord.when!({ ...agentCtx, editable: true })).toBe(true);
            chord.run({ ...agentCtx, editable: true });
            expect(globalStore.get(brainstormAtom("a1"))!.mode).toBe("brainstorm");
            // a typed answer keeps its letters: the dispatcher leaves an editable target alone
            expect(all.find((x) => x.id === "agent:brainstorm-option-a")!.when!({ ...agentCtx, editable: true })).toBe(
                false
            );
            ask(["A"]);
            expect(live("agent:brainstorm-option-a")).toBe(true);
            expect(live("agent:brainstorm-close")).toBe(true);
            expect(() => assertNoConflicts(all)).not.toThrow();
            openBrainstormDesign("a1", true);
            ask(["A", "B"]);
            expect(live("agent:brainstorm-option-a")).toBe(false);
            expect(live("agent:brainstorm-close")).toBe(true);
            setAgentView("a1", "terminal", 2);
            openBrainstormDesign("a1", false);
            expect(live("agent:brainstorm-option-a")).toBe(false);
            expect(live("agent:brainstorm-open")).toBe(true);
        } finally {
            detachBrainstorm("a1");
            detachCanvas("a1");
        }
    });

    // the design phase's question is the rail tab's: with the design opened over Chat the center holds none, so the letters
    // stand down and b leaves the design; the tab's own keys (railbrainstormpane.tsx) pick
    it("the option letters do nothing in the design phase, and b leaves the design instead of picking", () => {
        const model = withCanvas();
        attachBrainstorm("a1", { topic: "bs", cwd: "/p" }, 0);
        globalStore.set(listNavAtom, null);
        const all = [...buildGlobalBindings(model), ...buildListNavBindings(model), ...buildAgentBindings(model)];
        const live = (id: string) => all.find((x) => x.id === id)!.when!(agentCtx);
        const agentCtx: KeyContext = { surface: "agent", editable: false, modalOpen: false, leader: null };
        try {
            updateBrainstorm("a1", (s) => ({
                ...s,
                file: {
                    v: 1,
                    title: "T",
                    spec: "",
                    question: {
                        n: 1,
                        text: "Q",
                        part: "p",
                        options: ["A", "B", "C"].map((label) => ({ label, detail: "" })),
                    },
                    working: null,
                    parts: [],
                    history: [],
                    done: false,
                    check: null,
                    run: null,
                } as any,
            }));
            setAgentView("a1", "brainstorm", 1);
            expect(["a", "b", "c", "d"].map((k) => live(`agent:brainstorm-option-${k}`))).toEqual([
                false,
                false,
                false,
                false,
            ]);
            expect(live("agent:brainstorm-close")).toBe(true);
            expect(live("agent:brainstorm-open")).toBe(false);
            expect(() => assertNoConflicts(all)).not.toThrow();
        } finally {
            detachBrainstorm("a1");
            detachCanvas("a1");
        }
    });

    it("global + list-nav (controller active on a plain surface) has no key conflicts", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, { surface: "jarvis", navigableIds: [], cursorId: undefined, setCursor() {} });
        expect(() => assertNoConflicts([...buildGlobalBindings(model), ...buildListNavBindings(model)])).not.toThrow();
        globalStore.set(listNavAtom, null);
    });

    it("global + list-nav + agent bindings do not conflict (no controller)", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        expect(() =>
            assertNoConflicts([
                ...buildGlobalBindings(model),
                ...buildListNavBindings(model),
                ...buildAgentBindings(model),
            ])
        ).not.toThrow();
    });

    // Conversation History publishes its list cursor on Library; j/k belong to the list while it is up, on Library only
    it("global + list-nav + agent + library bindings do not conflict while Conversations is open with its cursor published", () => {
        const model = stubModel();
        globalStore.set(libraryTabAtom, "conversations");
        globalStore.set(listNavAtom, { surface: "library", navigableIds: ["all"], cursorId: "all", setCursor() {} });
        try {
            expect(() =>
                assertNoConflicts([
                    ...buildGlobalBindings(model),
                    ...buildListNavBindings(model),
                    ...buildAgentBindings(model),
                    ...buildLibraryBindings(model),
                ])
            ).not.toThrow();
            // not vacuous: the list's j is live on Library and not on the Agent surface, whose own d is not live on Library
            const lib = { surface: "library" as const, editable: false, modalOpen: false, leader: null };
            const agent = { ...lib, surface: "agent" as const };
            const listJ = buildListNavBindings(model).find((b) => b.id === "list:next-j")!;
            const agentD = buildAgentBindings(model).find((b) => b.id === "agent:toggle-rail")!;
            expect(listJ.when!(lib)).toBe(true);
            expect(listJ.when!(agent)).toBe(false);
            expect(agentD.when!(lib)).toBe(false);
        } finally {
            globalStore.set(libraryTabAtom, "conversations");
            globalStore.set(listNavAtom, null);
        }
    });

    // a council's r c m switch its views while it covers the terminal, or fills Conversations' council view; in the terminal
    // the agent's own r c m keep them
    it("the council view keys are live on a council and stand down in the terminal, without conflicting", () => {
        const model = stubModel();
        const all = () => [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildAgentBindings(model),
            ...buildLibraryBindings(model),
            ...buildCouncilBindings(),
            ...buildCouncilTabBindings(),
        ];
        const ctx = { surface: "agent" as const, editable: false, modalOpen: false, leader: null };
        const lib = { ...ctx, surface: "library" as const };
        const tabs = buildCouncilTabBindings();
        expect(tabs.map((b) => b.keys)).toEqual(["r", "c", "m"]);
        try {
            globalStore.set(centerModeAtom, "council");
            expect(() => assertNoConflicts(all())).not.toThrow();
            expect(tabs.every((b) => b.when!(ctx))).toBe(true);
            // a text field keeps its letters
            expect(tabs.some((b) => b.when!({ ...ctx, editable: true }))).toBe(false);
            globalStore.set(centerModeAtom, "terminal");
            expect(() => assertNoConflicts(all())).not.toThrow();
            expect(tabs.some((b) => b.when!(ctx))).toBe(false);
            // Library: Conversations' council view takes them, whatever Agent's centre shows
            globalStore.set(libraryTabAtom, "conversations");
            globalStore.set(libraryConvViewAtom, "council");
            expect(() => assertNoConflicts(all())).not.toThrow();
            expect(tabs.every((b) => b.when!(lib))).toBe(true);
            expect(tabs.some((b) => b.when!(ctx))).toBe(false);
            globalStore.set(libraryConvViewAtom, "list");
            expect(tabs.some((b) => b.when!(lib))).toBe(false);
        } finally {
            globalStore.set(centerModeAtom, "terminal");
            globalStore.set(libraryTabAtom, "conversations");
            globalStore.set(libraryConvViewAtom, "list");
        }
    });

    // The Canvases tab shows the gallery, with its own arrows, Enter and Escape in each of its views; none may meet the
    // agent's, the surface switch's `[` `]`, or the Escape that navigates
    it("global + list-nav + agent + library bindings do not conflict while Canvases is open, in any view", () => {
        const model = stubModel();
        globalStore.set(libraryTabAtom, "canvases");
        const libCtx = { surface: "library" as const, editable: false, modalOpen: false, leader: null };
        const all = [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildAgentBindings(model),
            ...buildLibraryBindings(model),
        ];
        const find = (id: string) => all.find((x) => x.id === id)!;
        try {
            for (const view of ["grid", "viewer", "cleanup"] as const) {
                inGallery(view, OPEN_DIR);
                expect(() => assertNoConflicts(all)).not.toThrow();
            }
            // not vacuous: each view's keys are live there and the surface's are not
            inGallery("grid");
            expect(find("canvases:left").when!(libCtx)).toBe(true);
            expect(find("canvases:prev-board").when!(libCtx)).toBe(false);
            expect(find("surface:prev").when!(libCtx)).toBe(true);
            inGallery("viewer", OPEN_DIR);
            expect(find("canvases:prev-board").when!(libCtx)).toBe(true);
            expect(find("canvases:prev-board-bracket").when!(libCtx)).toBe(true);
            expect(find("canvases:left").when!(libCtx)).toBe(false);
            expect(find("surface:prev").when!(libCtx)).toBe(false);
            expect(find("surface:next").when!(libCtx)).toBe(false);
            // clean up has its own arrows, Space and Escape; the grid's and the viewer's stand down
            inGallery("cleanup");
            for (const id of [
                "canvases:cleanup-left",
                "canvases:cleanup-down",
                "canvases:tick",
                "canvases:cleanup-cancel",
            ]) {
                expect(find(id).when!(libCtx)).toBe(true);
            }
            for (const id of ["canvases:left", "canvases:open", "canvases:prev-board", "canvases:back"]) {
                expect(find(id).when!(libCtx)).toBe(false);
            }
            expect(find("surface:back-home").when!(libCtx)).toBe(false);
            // [ ] stay the surface switch's: clean up has no use for them
            expect(find("surface:prev").when!(libCtx)).toBe(true);
            // the other tabs: the surface switch's [ ] are live whatever the gallery was left on
            inGallery("viewer", OPEN_DIR);
            for (const tab of ["conversations", "boards"] as const) {
                globalStore.set(libraryTabAtom, tab);
                expect(find("surface:prev").when!(libCtx)).toBe(true);
                expect(find("canvases:prev-board").when!(libCtx)).toBe(false);
            }
        } finally {
            globalStore.set(libraryTabAtom, "conversations");
            inGallery("grid");
        }
    });

    // Escape in a viewer or the clean-up mode goes back to the grid; only the grid's Escape navigates
    it("hands Escape to the viewer and to clean up, and to the surface only from the grid", () => {
        const model = stubModel();
        const libCtx = { surface: "library" as const, editable: false, modalOpen: false, leader: null };
        const all = [...buildGlobalBindings(model), ...buildAgentBindings(model)];
        const home = all.find((x) => x.id === "surface:back-home")!;
        const back = all.find((x) => x.id === "canvases:back")!;
        const cancel = all.find((x) => x.id === "canvases:cleanup-cancel")!;
        globalStore.set(libraryTabAtom, "canvases");
        try {
            inGallery("grid");
            expect(home.when!(libCtx)).toBe(true);
            expect(back.when!(libCtx)).toBe(false);
            expect(cancel.when!(libCtx)).toBe(false);
            inGallery("viewer", OPEN_DIR);
            expect(home.when!(libCtx)).toBe(false);
            expect(back.when!(libCtx)).toBe(true);
            expect(cancel.when!(libCtx)).toBe(false);
            // inside a field the field keeps its Escape
            expect(back.when!({ ...libCtx, editable: true })).toBe(false);
            // clean up: Escape cancels clean up and nothing else, whatever else is open or focused
            inGallery("cleanup");
            expect(home.when!(libCtx)).toBe(false);
            expect(back.when!(libCtx)).toBe(false);
            expect(cancel.when!(libCtx)).toBe(true);
            expect(cancel.when!({ ...libCtx, editable: true })).toBe(false);
            expect(cancel.when!({ ...libCtx, modalOpen: true })).toBe(false);
            expect(cancel.when!({ ...libCtx, surface: "jarvis" })).toBe(false);
            // only one Escape binding claims the key in clean up
            expect(all.filter((x) => x.keys === "Escape" && x.when?.(libCtx)).map((x) => x.id)).toEqual([
                "canvases:cleanup-cancel",
            ]);
            // another tab keeps the plain rule whatever the gallery was left on
            globalStore.set(libraryTabAtom, "conversations");
            expect(home.when!(libCtx)).toBe(true);
            expect(cancel.when!(libCtx)).toBe(false);
        } finally {
            globalStore.set(libraryTabAtom, "conversations");
            inGallery("grid");
        }
    });

    // One Escape never means two things on Library: with a session, a run, a pair, a council or a canvas open the press goes
    // to that, and only from a list does it navigate
    it("Library's Escape has one claimant in every state the surface can be in", () => {
        const model = stubModel();
        const libCtx = { surface: "library" as const, editable: false, modalOpen: false, leader: null };
        const all = [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildAgentBindings(model),
            ...buildLibraryBindings(model),
            ...buildCouncilBindings(),
        ];
        const claimants = () => all.filter((b) => b.keys === "Escape" && b.when?.(libCtx) === true).map((b) => b.id);
        try {
            for (const tab of ["conversations", "canvases", "boards"] as const) {
                for (const conv of ["list", "session", "run", "council", "pair"] as const) {
                    for (const view of ["grid", "viewer", "cleanup", "scan"] as const) {
                        globalStore.set(libraryTabAtom, tab);
                        globalStore.set(libraryConvViewAtom, conv);
                        inGallery(view, OPEN_DIR);
                        expect(claimants(), `${tab}/${conv}/${view}`).toHaveLength(1);
                    }
                }
            }
        } finally {
            globalStore.set(libraryTabAtom, "conversations");
            globalStore.set(libraryConvViewAtom, "list");
            globalStore.set(councilChatNavAtom, null);
            inGallery("grid");
        }
    });

    it("Escape stays unambiguous on the Diff surface with filters active", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        globalStore.set(diffScopeAtom, null);
        globalStore.set(historyFiltersAtom, { author: "dana", path: "", text: "" });
        expect(() => assertNoConflicts([...buildGlobalBindings(model), ...buildFilesBindings()])).not.toThrow();
        globalStore.set(historyFiltersAtom, NO_FILTERS);
    });

    // The Code surface holds Ctrl+S save, which deliberately survives `editable`, so it is the
    // surface most likely to collide with a global chord. It went uncovered when the surface
    // landed; this is the guard — and it is what would catch Code re-claiming Ctrl+P for files
    // now that the global palette binding owns that key on every surface.
    it("global + code-surface bindings do not conflict, editable or not", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        expect(() => assertNoConflicts([...buildGlobalBindings(model), ...buildCodeBindings()])).not.toThrow();
    });

    // The tree keys are bare letters and arrows, live only while the tree pane holds focus. With
    // focus false they are inert and prove nothing, so assert with focus TRUE — and with a list-nav
    // controller published for another surface, which is the state the shared j/k bindings need to
    // be inert in.
    it("global + list-nav + code tree keys (tree focused) do not conflict", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, { surface: "jarvis", navigableIds: [], cursorId: undefined, setCursor() {} });
        globalStore.set(codeTreeFocusedAtom, true);
        try {
            expect(() =>
                assertNoConflicts([
                    ...buildGlobalBindings(model),
                    ...buildListNavBindings(model),
                    ...buildCodeBindings(),
                ])
            ).not.toThrow();
        } finally {
            globalStore.set(codeTreeFocusedAtom, false);
            globalStore.set(listNavAtom, null);
        }
    });

    it("global + cockpit-grid documentation bindings do not conflict", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        expect(() => assertNoConflicts([...buildGlobalBindings(model), ...buildCockpitBindings()])).not.toThrow();
    });

    // The Usage tab arrows sit beside the agent surface's and the Code tree's arrows; each is gated by its surface,
    // so none may claim a key another holds on the same surface, and the list nav (j/k/↑/↓/Enter) stays apart.
    it("global + list-nav + usage tab keys do not conflict with the arrow keys of other surfaces", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, { surface: "usage", navigableIds: [], cursorId: undefined, setCursor() {} });
        try {
            expect(() =>
                assertNoConflicts([
                    ...buildGlobalBindings(model),
                    ...buildListNavBindings(model),
                    ...buildAgentBindings(model),
                    ...buildCodeBindings(),
                    ...buildUsageBindings({ prevTab() {}, nextTab() {}, analyze() {} }),
                ])
            ).not.toThrow();
        } finally {
            globalStore.set(listNavAtom, null);
        }
    });

    it("global + channels ask bindings (with an active asking worker) do not conflict", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        const askRef = { current: { id: "w1", state: "asking" } as AgentVM };
        expect(() =>
            assertNoConflicts([...buildGlobalBindings(model), ...buildChannelsAskBindings(model, askRef)])
        ).not.toThrow();
    });

    it("global + list-nav + jarvis-surface bindings do not conflict (the Subjects cursor published)", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, { surface: "jarvis", navigableIds: [], cursorId: undefined, setCursor() {} });
        expect(() =>
            assertNoConflicts([
                ...buildGlobalBindings(model),
                ...buildListNavBindings(model),
                ...buildJarvisBindings(model),
            ])
        ).not.toThrow();
        globalStore.set(listNavAtom, null);
    });

    it("global + ask + jarvis-surface bindings do not conflict (a worker asking, no list cursor)", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, null);
        const askRef = { current: { id: "w1", state: "asking" } as AgentVM };
        expect(() =>
            assertNoConflicts([
                ...buildGlobalBindings(model),
                ...buildChannelsAskBindings(model, askRef),
                ...buildJarvisBindings(model),
            ])
        ).not.toThrow();
    });

    // KNOWN DEFECT, pinned rather than hidden: with the Subjects cursor published *and* a worker asking —
    // the ordinary state of the Jarvis surface — list:activate and channels:submit both claim Enter.
    // matchBinding returns the first match only and the dispatcher does not fall through on `run() === false`
    // (dispatcher.ts runBinding), so the ask's documented Enter never reaches submitAnswer. Predates the
    // Jarvis keys added here; fixing it means either dispatcher fall-through (a global semantic change) or a
    // precedence rule between the two. When it is fixed, this expectation flips to .not.toThrow.
    it("documents the Enter overlap between the list cursor and an ask (pre-existing)", () => {
        const model = stubModel();
        globalStore.set(listNavAtom, { surface: "jarvis", navigableIds: [], cursorId: undefined, setCursor() {} });
        const askRef = { current: { id: "w1", state: "asking" } as AgentVM };
        expect(() =>
            assertNoConflicts([
                ...buildGlobalBindings(model),
                ...buildListNavBindings(model),
                ...buildChannelsAskBindings(model, askRef),
            ])
        ).toThrow(/key conflict "Enter" between "list:activate" and "channels:submit"/);
        globalStore.set(listNavAtom, null);
    });

    // the initiative in the Brief's sheet (spec decision 7): its j/k/Enter step its chunks, not the page's rows under
    // it, and in a chunk view Escape goes back to the initiative rather than closing the sheet or leaving the surface
    it("hands j, k and Enter to the initiative sheet, and Escape to its chunk view, without conflicting", () => {
        const model = stubModel();
        const jarvisCtx = { surface: "jarvis" as const, editable: false, modalOpen: false, leader: null };
        globalStore.set(listNavAtom, { surface: "jarvis", navigableIds: [], cursorId: undefined, setCursor() {} });
        const all = [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildJarvisBindings(model),
            ...buildInitiativeSheetBindings({ step() {}, open() {}, statusMenu() {}, setStatus() {}, back() {} }),
        ];
        const live = (key: string) => all.filter((b) => b.keys === key && (b.when ? b.when(jarvisCtx) : true));
        expect(live("j").map((b) => b.id)).toEqual(["list:next-j"]);
        expect(live("s")).toEqual([]);

        // the sheet is a ModalShell (variant sheet): registered, it holds Escape away from back-home
        const unregister = registerModal("brief-sheet", "sheet");
        globalStore.set(activeSubjectAtom, { kind: "effort", id: "e1" });
        globalStore.set(briefSheetOpenAtom, true);
        try {
            expect(globalStore.get(initiativeSheetOpenAtom)).toBe(true);
            expect(live("j").map((b) => b.id)).toEqual(["jarvis:sheet-next-chunk"]);
            expect(live("Enter").map((b) => b.id)).toEqual(["jarvis:sheet-open-chunk"]);
            // the plan view: no chunk open, so s, the digits and Escape stay off (Escape closes the sheet itself)
            expect(live("s")).toEqual([]);
            expect(live("Escape")).toEqual([]);
            expect(() => assertNoConflicts(all)).not.toThrow();

            globalStore.set(initiativeSheetAtom, { view: "plan", chunk: "Spec" });
            expect(live("s").map((b) => b.id)).toEqual(["jarvis:sheet-status-menu"]);
            expect(live("3").map((b) => b.id)).toEqual(["jarvis:sheet-status-3"]);
            expect(live("Escape").map((b) => b.id)).toEqual(["jarvis:sheet-chunk-back"]);
            expect(() => assertNoConflicts(all)).not.toThrow();
        } finally {
            unregister();
            globalStore.set(initiativeSheetAtom, { view: "plan", chunk: null });
            globalStore.set(briefSheetOpenAtom, false);
            globalStore.set(activeSubjectAtom, null);
            globalStore.set(listNavAtom, null);
        }
    });

    it("hands Escape to the files surface while compare is on, without conflicting", () => {
        const model = stubModel();
        const filesCtx = { surface: "files" as const, editable: false, modalOpen: false, leader: null };
        const all = [...buildGlobalBindings(model), ...buildFilesBindings()];
        const backHome = all.find((b) => b.id === "surface:back-home")!;
        const exitCompare = all.find((b) => b.id === "files:exit-compare")!;

        // compare is on when the stored range says so, so this drives it the way the surface does
        globalStore.set(diffScopeAtom, null);
        expect(backHome.when!(filesCtx)).toBe(true);
        expect(exitCompare.when!(filesCtx)).toBe(false);

        globalStore.set(diffScopeAtom, {
            repo: { origin: { kind: "agent", id: "a1" }, label: "a1" },
            range: { kind: "compare", base: "main", head: "feat", form: "mergebase", from: { kind: "working" } },
        });
        // compare owns Escape: exactly one of the two is live, so the key never means two things
        expect(backHome.when!(filesCtx)).toBe(false);
        expect(exitCompare.when!(filesCtx)).toBe(true);
        expect(() => assertNoConflicts(all)).not.toThrow();
        globalStore.set(diffScopeAtom, null);
    });

    it("leaves Escape to an open modal rather than going home under it", () => {
        const model = stubModel();
        const jarvisCtx = { surface: "jarvis" as const, editable: false, modalOpen: false, leader: null };
        const backHome = buildGlobalBindings(model).find((b) => b.id === "surface:back-home")!;
        expect(backHome.when!(jarvisCtx)).toBe(true);
        const unregister = registerModal("profile");
        expect(backHome.when!(jarvisCtx)).toBe(false);
        unregister();
        expect(backHome.when!(jarvisCtx)).toBe(true);
    });

    it("global + agent + jarvis + files bindings do not conflict in leader posture either", () => {
        const model = stubModel();
        expect(() =>
            assertNoConflicts([
                ...buildGlobalBindings(model),
                ...buildAgentBindings(model),
                ...buildJarvisBindings(model),
                ...buildFilesBindings(),
            ])
        ).not.toThrow();
    });

    it("registers agent:return-nav on Shift:Escape, active only in the terminal", () => {
        const model = stubModel();
        const b = buildAgentBindings(model).find((x) => x.id === "agent:return-nav");
        expect(b?.keys).toBe("Shift:Escape");
        // fires only while the TUI owns focus (editable) on the agent surface
        expect(b?.when?.({ surface: "agent", editable: true, modalOpen: false, leader: null })).toBe(true);
        expect(b?.when?.({ surface: "agent", editable: false, modalOpen: false, leader: null })).toBe(false);
    });
});

// Guards the hand-maintained list in whenstate.ts, which is what lets the hints footer stay reactive
// to state a when(ctx) predicate reads outside of ctx (see docs/open-issues.md, "Hints-footer
// staleness"). A predicate reading an atom this list doesn't have reproduces that staleness bug for
// whatever the predicate gates; a stale entry that no predicate reads any more makes the footer
// re-render on unrelated state for no reason. Both directions are checked mechanically here instead of
// trusted to whoever last edited bindings.ts.
describe("PREDICATE_ATOMS completeness (whenstate.ts)", () => {
    it("matches exactly the atoms a when() predicate can read — no more, no less", () => {
        // a focused canvas, so the canvas guards read its atom rather than stopping at an empty focus id
        const model = withCanvas();
        const askRef = { current: { id: "w1", state: "asking" } as AgentVM };
        const all: Binding[] = [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildChannelsAskBindings(model, askRef),
            ...buildJarvisBindings(model),
            ...buildInitiativeSheetBindings({}),
            ...buildCockpitBindings(),
            ...buildAgentBindings(model),
            ...buildFilesBindings(),
            ...buildCodeBindings(),
            ...buildLibraryBindings(model),
            ...buildCouncilBindings(),
            ...buildCouncilTabBindings(),
        ];

        // Neutral so no `&&` chain (e.g. surface:back-home's, subagent:back's) short-circuits before
        // reaching a later globalStore.get — a short-circuited read would falsely report a registered
        // atom as unused.
        globalStore.set(diffScopeAtom, null);
        globalStore.set(autonomyPanelOpenAtom, false);
        globalStore.set(petPeekOpenAtom, false);
        globalStore.set(renamingRowAtom, null);

        const seen = new Set<unknown>();
        const realGet = globalStore.get;
        (globalStore as { get: typeof globalStore.get }).get = ((a: unknown) => {
            seen.add(a);
            return (realGet as (a: unknown) => unknown)(a);
        }) as typeof globalStore.get;
        try {
            // the terminal's centre, and a council's: with the centre on a council the agent keys stop at centerAtRest and
            // agent:leave-center reads the council chat's nav. And Library's tabs: the gallery's predicates read the
            // gallery's atom only on Canvases, the Escape that leaves a council reads the chat's nav only on Conversations'
            // council view
            for (const [centre, tab, conv] of [
                ["terminal", "conversations", "list"],
                ["council", "canvases", "list"],
                ["terminal", "conversations", "council"],
            ] as const) {
                globalStore.set(centerModeAtom, centre);
                globalStore.set(libraryTabAtom, tab);
                globalStore.set(libraryConvViewAtom, conv);
                for (const ctx of contexts()) {
                    for (const binding of all) {
                        binding.when?.(ctx);
                    }
                }
            }
        } finally {
            (globalStore as { get: typeof globalStore.get }).get = realGet;
            globalStore.set(centerModeAtom, "terminal");
            globalStore.set(libraryTabAtom, "conversations");
            globalStore.set(libraryConvViewAtom, "list");
            globalStore.set(diffScopeAtom, null);
            globalStore.set(renamingRowAtom, null);
            detachCanvas("a1");
        }

        // the focus id, the roster, and the focused agent's canvas, review, brainstorm and exit atoms are watched by
        // watchFocusedAgent, not listed; a1 is not in the stub roster, so its block id is ""
        const registered = new Set<unknown>([
            ...PREDICATE_ATOMS,
            model.focusIdAtom,
            model.agentsAtom,
            canvasStateAtom("a1"),
            docReviewStateAtom("a1"),
            brainstormAtom("a1"),
            getProcExitAtom(""),
        ]);
        const missing = [...seen].filter((a) => !registered.has(a));
        const unused = PREDICATE_ATOMS.filter((a) => !seen.has(a));
        expect(missing).toEqual([]); // a when() predicate reads an atom whenstate.ts doesn't watch
        expect(unused).toEqual([]); // whenstate.ts watches an atom no when() predicate reads
    });
});

// The Kael sync's keys: Code's symbols, review and Alt+arrows from the editor, Diff's comment keys, and Usage's By work
// Escape. Escape is the key two global bindings could share, so it is checked with By work drilled and with a menu open.
describe("Kael sync keys do not conflict", () => {
    const codeModel = () => ({
        ...stubModel(),
        paletteOpenAtom: atom(false),
        paletteSeedAtom: atom<string | null>(null) as PrimitiveAtom<string | null>,
    });

    it("global + list-nav + agent + files + code (with its model) + usage keys, By work drilled or not", () => {
        const model = codeModel();
        globalStore.set(listNavAtom, { surface: "usage", navigableIds: [], cursorId: undefined, setCursor() {} });
        const build = () => [
            ...buildGlobalBindings(model),
            ...buildListNavBindings(model),
            ...buildAgentBindings(model),
            ...buildFilesBindings(),
            ...buildCodeBindings(model as any),
            ...buildUsageBindings({ prevTab() {}, nextTab() {}, analyze() {} }),
        ];
        try {
            expect(() => assertNoConflicts(build())).not.toThrow();
            globalStore.set(usageLensAtom, "work");
            expect(() => assertNoConflicts(build())).not.toThrow();
            globalStore.set(usageWorkScopeAtom, "effort:e1");
            expect(() => assertNoConflicts(build())).not.toThrow();
            globalStore.set(usageWorkItemAtom, { key: "run:r1", back: "all" } as any);
            expect(() => assertNoConflicts(build())).not.toThrow();
            globalStore.set(escapeMenusOpenAtom, 1);
            expect(() => assertNoConflicts(build())).not.toThrow();
        } finally {
            globalStore.set(listNavAtom, null);
            globalStore.set(usageLensAtom, "provider");
            globalStore.set(usageWorkScopeAtom, "all");
            globalStore.set(usageWorkItemAtom, null);
            globalStore.set(escapeMenusOpenAtom, 0);
        }
    });

    it("the Code tree keys and the Kael Code keys do not conflict with the tree focused", () => {
        const model = codeModel();
        globalStore.set(codeTreeFocusedAtom, true);
        try {
            expect(() =>
                assertNoConflicts([
                    ...buildGlobalBindings(model),
                    ...buildListNavBindings(model),
                    ...buildCodeBindings(model as any),
                ])
            ).not.toThrow();
        } finally {
            globalStore.set(codeTreeFocusedAtom, false);
        }
    });

    // evaluates every predicate of the keys above with globalStore.get watched: each atom they read is one PREDICATE_ATOMS
    // lists (the full sweep above runs buildCodeBindings with no model; this one runs the keys that need it)
    it("every atom the new predicates read is one whenstate.ts watches", () => {
        const model = codeModel();
        const all: Binding[] = [
            ...buildGlobalBindings(model),
            ...buildFilesBindings(),
            ...buildCodeBindings(model as any),
        ];
        const seen = new Set<unknown>();
        const realGet = globalStore.get;
        (globalStore as { get: typeof globalStore.get }).get = ((a: unknown) => {
            seen.add(a);
            return (realGet as (a: unknown) => unknown)(a);
        }) as typeof globalStore.get;
        try {
            for (const ctx of contexts()) {
                for (const binding of all) {
                    binding.when?.(ctx);
                }
            }
        } finally {
            (globalStore as { get: typeof globalStore.get }).get = realGet;
        }
        for (const watched of [escapeMenusOpenAtom, usageLensAtom, usageWorkScopeAtom, usageWorkItemAtom]) {
            expect(seen.has(watched)).toBe(true);
            expect(PREDICATE_ATOMS).toContain(watched);
        }
    });
});
