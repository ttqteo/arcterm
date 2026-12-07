// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import {
    answerLine,
    coalesce,
    diffEvents,
    notifyEventOf,
    osText,
    parseTarget,
    petEventOf,
    routeNotify,
    saysOnSprout,
    snapshotOf,
    stillWaiting,
    toastOf,
    type NotifyEvent,
    type RouteCtx,
} from "./notifyevents";

const agent = (id: string, state: AgentVM["state"], extra: Partial<AgentVM> = {}): AgentVM =>
    ({ id, name: `agent ${id}`, task: `task ${id}`, state, ...extra }) as AgentVM;
const item = (key: string, kind = "gate"): AttentionItem =>
    ({ kind, key, source: "lead", text: `decide ${key}`, action: "", phaseidx: 0, waitingsince: 0 }) as AttentionItem;
const snap = (agents: AgentVM[], attention: AttentionItem[] = [], loaded = true) =>
    snapshotOf(agents, attention, loaded);

describe("diffEvents", () => {
    it("emits nothing for the first snapshot", () => {
        expect(diffEvents(null, snap([agent("a", "asking")], [item("g1")]))).toEqual([]);
    });
    it("marks a request from an agent stopped at a prompt", () => {
        const [e] = diffEvents(snap([agent("a", "working")]), snap([agent("a", "asking", { atPrompt: true })]));
        expect(e).toMatchObject({ kind: "request", atPrompt: true });
        const [q] = diffEvents(snap([agent("b", "working")]), snap([agent("b", "asking")]));
        expect(q.atPrompt).toBeFalsy();
    });
    it("emits a loud request when a known agent starts asking", () => {
        const [e] = diffEvents(snap([agent("a", "working")]), snap([agent("a", "asking")]));
        expect(e).toMatchObject({
            kind: "request",
            target: { kind: "agent", agentId: "a" },
            label: "Needs you",
            tone: "asking",
            loud: true,
        });
        expect(e.title).toBe("agent a");
    });
    it("uses the ask's first question line as the body", () => {
        const asking = agent("a", "asking", {
            ask: { questions: [{ question: "Pick one\nmore" }] } as unknown as AgentVM["ask"],
        });
        expect(diffEvents(snap([agent("a", "working")]), snap([asking]))[0].body).toBe("Pick one");
    });
    it("does not repeat a request while the agent keeps asking", () => {
        expect(diffEvents(snap([agent("a", "asking")]), snap([agent("a", "asking")]))).toEqual([]);
    });
    it("ignores an agent it has not seen before, whatever its state", () => {
        expect(diffEvents(snap([]), snap([agent("a", "asking")]))).toEqual([]);
    });
    it("emits a quiet reply on working -> idle", () => {
        const [e] = diffEvents(snap([agent("a", "working")]), snap([agent("a", "idle")]));
        expect(e).toMatchObject({
            kind: "reply",
            target: { kind: "agent", agentId: "a" },
            label: "Finished",
            tone: "done",
            loud: false,
        });
        expect(e.title).toBe("agent a");
        expect(e.body).toBe("task a");
    });
    it("names the agent's project, and drops a task that only repeats the name", () => {
        const before = agent("a", "working", { task: "agent a", project: "arcterm" });
        const [e] = diffEvents(snap([before]), snap([{ ...before, state: "idle" }]));
        expect(e.body).toBe("");
        expect(e.meta).toBe("arcterm");
    });
    it("emits no reply for an agent working for a run", () => {
        expect(
            diffEvents(snap([agent("w", "working", { runId: "r1" })]), snap([agent("w", "idle", { runId: "r1" })]))
        ).toEqual([]);
    });
    // a launch that died goes from booting to idle without a turn ever ending: "Finished" is the wrong word for it
    it("emits no reply for a launch the controller refused to start", () => {
        const before = agent("a", "working");
        expect(
            diffEvents(snap([before]), snap([{ ...before, state: "idle", startError: "codex not on PATH" }]))
        ).toEqual([]);
    });
    it("emits no reply for a launch that exited before it started a session", () => {
        const before = agent("a", "working");
        expect(diffEvents(snap([before]), snap([{ ...before, state: "idle", exitedBeforeSession: true }]))).toEqual([]);
    });
    it("still emits a reply for a plain working -> idle move beside a dead launch", () => {
        const dead = agent("a", "working");
        const plain = agent("b", "working");
        const events = diffEvents(
            snap([dead, plain]),
            snap([
                { ...dead, state: "idle", exitedBeforeSession: true },
                { ...plain, state: "idle" },
            ])
        );
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ kind: "reply", label: "Finished", target: { kind: "agent", agentId: "b" } });
    });
    it("carries whether the launch died in the snapshot, for a start error and for an exit alike", () => {
        const snapshot = snap([
            agent("a", "idle", { startError: "boom" }),
            agent("b", "idle", { exitedBeforeSession: true }),
            agent("c", "idle"),
        ]);
        expect(snapshot.agents.get("a")?.launchDied).toBe(true);
        expect(snapshot.agents.get("b")?.launchDied).toBe(true);
        expect(snapshot.agents.get("c")?.launchDied).toBeFalsy();
    });
    it("emits a loud attention event for a new decision item, once", () => {
        const before = snap([], [item("g1")]);
        const after = snap([], [item("g1"), item("g2", "run-land-held")]);
        const evs = diffEvents(before, after);
        expect(evs).toHaveLength(1);
        expect(evs[0]).toMatchObject({
            kind: "attention",
            target: { kind: "attention", key: "g2" },
            label: "Decision",
            tone: "asking",
            title: "decide g2",
            loud: true,
        });
        expect(diffEvents(after, after)).toEqual([]);
    });
    it("skips asks in attention (the roster covers asks)", () => {
        expect(diffEvents(snap([], []), snap([], [item("ask:b", "ask")]))).toEqual([]);
    });
    it("takes the first loaded attention list as a baseline", () => {
        expect(diffEvents(snap([], [], false), snap([], [item("g1")], true))).toEqual([]);
    });
    it("fires an item again after it left the list and came back", () => {
        // the model keeps no seen set: the previous snapshot is the memory, so an item absent from it is new
        expect(diffEvents(snap([], []), snap([], [item("g1")]))).toHaveLength(1);
    });
});

describe("notifyEventOf", () => {
    it("maps a wsh notify to a quiet notify event", () => {
        expect(notifyEventOf({ title: "Build", message: "done", level: "info" })).toMatchObject({
            kind: "notify",
            title: "Build",
            body: "done",
            loud: false,
            target: { kind: "none" },
        });
    });
    it("drops an empty one", () => {
        expect(notifyEventOf(undefined)).toBeNull();
        expect(notifyEventOf({ title: "", message: "", level: "info" })).toBeNull();
    });
});

describe("parseTarget", () => {
    it("reads the target an OS toast carried back", () => {
        expect(parseTarget('{"kind":"agent","agentId":"a"}')).toEqual({ kind: "agent", agentId: "a" });
    });
    it("falls back to none for garbage or a payload with no kind", () => {
        expect(parseTarget("not json")).toEqual({ kind: "none" });
        expect(parseTarget("{}")).toEqual({ kind: "none" });
        expect(parseTarget(undefined)).toEqual({ kind: "none" });
    });
});

const ctx = (over: Partial<RouteCtx> = {}): RouteCtx => ({
    focused: true,
    size: "full",
    viewing: new Set(),
    settings: { os: true, toast: true, reply: true },
    ...over,
});
const ev = (kind: NotifyEvent["kind"], agentId = "a"): NotifyEvent => ({
    kind,
    target: kind === "notify" ? { kind: "none" } : { kind: "agent", agentId },
    label: kind,
    tone: "info",
    title: "t",
    body: "",
    loud: kind === "request",
});

describe("routeNotify", () => {
    // the pet's bubble says it, and you are already looking at the pet's "?": a toast too would say it twice
    it("leaves a focused request to the pet", () => expect(routeNotify(ev("request"), ctx())).toBe("avatar"));
    it("leaves a focused decision to the pet", () => expect(routeNotify(ev("attention"), ctx())).toBe("avatar"));
    it("leaves it to the pet even with in-app toasts off", () =>
        expect(routeNotify(ev("request"), ctx({ settings: { os: true, toast: false, reply: true } }))).toBe("avatar"));
    it("toasts a focused finished turn", () => expect(routeNotify(ev("reply"), ctx())).toBe("toast"));
    // in Float, Sprout walks the ledge and says what a toast said, a finished turn included
    it("leaves a request in Float to Sprout", () =>
        expect(routeNotify(ev("request"), ctx({ size: "float" }))).toBe("avatar"));
    it("leaves a wsh notify in Float to Sprout", () =>
        expect(routeNotify(ev("notify"), ctx({ size: "float" }))).toBe("avatar"));
    it("says a finished turn in Float as Sprout's bubble", () =>
        expect(routeNotify(ev("reply"), ctx({ size: "float" }))).toBe("avatar"));
    it("still sends a backgrounded Float's news to the OS", () =>
        expect(routeNotify(ev("request"), ctx({ size: "float", focused: false }))).toBe("os"));
    // folded, Sprout floats over every app and says it all; in the background it may be on another Space or under a
    // fullscreen app, so what needs you goes to the OS as well, late (saysOnSprout keeps the bubble)
    it("leaves everything to the folded Sprout while arcterm is in front", () => {
        for (const kind of ["request", "reply", "notify", "attention"] as const) {
            expect(routeNotify(ev(kind), ctx({ size: "sprout" }))).toBe("avatar");
        }
    });
    it("holds what needs you for the OS while folded in the background", () => {
        const loud = (kind: NotifyEvent["kind"]) => ({ ...ev(kind), loud: true });
        expect(routeNotify(loud("request"), ctx({ size: "sprout", focused: false }))).toBe("os-later");
        expect(routeNotify(loud("attention"), ctx({ size: "sprout", focused: false }))).toBe("os-later");
        expect(routeNotify(ev("reply"), ctx({ size: "sprout", focused: false }))).toBe("avatar");
        expect(routeNotify(ev("notify"), ctx({ size: "sprout", focused: false }))).toBe("avatar");
    });
    it("keeps a folded background notice on Sprout with OS notifications off", () =>
        expect(
            routeNotify(
                { ...ev("request"), loud: true },
                ctx({ size: "sprout", focused: false, settings: { os: false, toast: true, reply: true } })
            )
        ).toBe("avatar"));
    // the floated terminal is hidden while folded: its agent is not in view
    it("has nothing in view while folded", () =>
        expect(routeNotify(ev("request"), ctx({ size: "sprout", viewing: new Set(["a"]) }))).toBe("avatar"));
    it("honours notify:reply off while folded", () =>
        expect(
            routeNotify(ev("reply"), ctx({ size: "sprout", settings: { os: true, toast: true, reply: false } }))
        ).toBe("none"));
    it("goes to the OS while backgrounded", () =>
        expect(routeNotify(ev("request"), ctx({ focused: false }))).toBe("os"));
    it("says nothing about the agent in view", () =>
        expect(routeNotify(ev("request"), ctx({ viewing: new Set(["a"]) }))).toBe("none"));
    it("leaves a focused wsh notify to the avatar", () => expect(routeNotify(ev("notify"), ctx())).toBe("avatar"));
    it("sends a backgrounded wsh notify to the OS", () =>
        expect(routeNotify(ev("notify"), ctx({ focused: false }))).toBe("os"));
    it("honours notify:os off", () =>
        expect(
            routeNotify(ev("request"), ctx({ focused: false, settings: { os: false, toast: true, reply: true } }))
        ).toBe("none"));
    it("honours notify:toast off", () =>
        expect(routeNotify(ev("reply"), ctx({ settings: { os: true, toast: false, reply: true } }))).toBe("none"));
    it("honours notify:reply off, focused or not", () => {
        const off = { os: true, toast: true, reply: false };
        expect(routeNotify(ev("reply"), ctx({ settings: off }))).toBe("none");
        expect(routeNotify(ev("reply"), ctx({ focused: false, settings: off }))).toBe("none");
    });
});

describe("saysOnSprout", () => {
    it("is Sprout's when routed to it, and folded whatever the route but none", () => {
        expect(saysOnSprout("avatar", "full")).toBe(true);
        expect(saysOnSprout("os", "sprout")).toBe(true);
        expect(saysOnSprout("os-later", "sprout")).toBe(true);
        expect(saysOnSprout("os", "float")).toBe(false);
        expect(saysOnSprout("toast", "full")).toBe(false);
        expect(saysOnSprout("none", "sprout")).toBe(false);
    });
});

describe("stillWaiting", () => {
    const decision: NotifyEvent = { ...ev("attention"), target: { kind: "attention", key: "k" } };
    it("holds a request while its agent still asks", () => {
        expect(stillWaiting(ev("request"), [{ id: "a", state: "asking" }], [])).toBe(true);
        expect(stillWaiting(ev("request"), [{ id: "a", state: "working" }], [])).toBe(false);
        expect(stillWaiting(ev("request"), [], [])).toBe(false);
    });
    it("holds a decision while it is still listed", () => {
        expect(stillWaiting(decision, [], [{ key: "k" }])).toBe(true);
        expect(stillWaiting(decision, [], [{ key: "other" }])).toBe(false);
    });
    it("holds nothing else", () => {
        expect(stillWaiting(ev("reply"), [{ id: "a", state: "asking" }], [])).toBe(false);
    });
});

describe("petEventOf", () => {
    const decision: NotifyEvent = {
        kind: "attention",
        target: { kind: "attention", key: "gate:r1" },
        label: "Decision",
        tone: "asking",
        title: "Review the plan for run r1",
        body: "lead",
        loud: true,
    };

    it("says a decision as a Needs-you utterance keyed by its item", () => {
        expect(petEventOf(decision, 1000, "full")).toEqual({
            id: "needs:gate:r1",
            at: 1000,
            kind: "ask",
            text: "Review the plan for run r1",
        });
    });

    // an agent's question and a wsh notify already reach the pet from their own events
    it("leaves an agent's request and a wsh notify to the pet's own sources", () => {
        expect(petEventOf(ev("request"), 1000, "float")).toBeNull();
        expect(petEventOf(ev("notify"), 1000, "float")).toBeNull();
    });

    // a permission prompt raises no agent:ask, so in Float and folded nothing else would say it
    it("says a request from an agent at a prompt in Float and folded, not in Full", () => {
        const prompt: NotifyEvent = {
            ...ev("request", "t1"),
            title: "loom",
            body: "Waiting for your input",
            atPrompt: true,
        };
        const said = {
            id: "request:t1:1000",
            at: 1000,
            kind: "ask",
            text: "Waiting for your input",
            sources: [{ ref: "agent:t1", title: "loom", sourceType: "" }],
        };
        expect(petEventOf(prompt, 1000, "float")).toEqual(said);
        expect(petEventOf(prompt, 1000, "sprout")).toEqual(said);
        expect(petEventOf(prompt, 1000, "full")).toBeNull();
    });

    it("says a finished turn and its project, which opens its agent", () => {
        const done: NotifyEvent = { ...ev("reply", "t1"), title: "loom", body: "Fix the race", meta: "arcterm" };
        expect(petEventOf(done, 1000, "float")).toEqual({
            id: "reply:t1:1000",
            at: 1000,
            kind: "notify",
            text: "loom finished",
            detail: "Fix the race",
            project: "arcterm",
            sources: [{ ref: "agent:t1", title: "loom", sourceType: "" }],
        });
    });
});

describe("coalesce", () => {
    it("passes one or two events through", () => {
        const two = [ev("request"), ev("reply", "b")];
        expect(coalesce(two)).toEqual(two);
    });
    it("folds three or more into one summary on the Cockpit", () => {
        const [s, ...rest] = coalesce([ev("request"), ev("request", "b"), ev("reply", "c"), ev("notify")]);
        expect(rest).toEqual([]);
        expect(s).toMatchObject({
            kind: "summary",
            target: { kind: "cockpit" },
            label: "Needs you",
            tone: "asking",
            loud: true,
        });
        expect(s.title).toBe("2 waiting on you · 1 replied · 1 message");
    });
    it("is quiet when nothing in it is loud", () => {
        expect(coalesce([ev("reply"), ev("reply", "b"), ev("reply", "c")])[0]).toMatchObject({
            loud: false,
            title: "3 replied",
        });
    });
});

describe("osText", () => {
    const e = (over: Partial<NotifyEvent>): NotifyEvent => ({ ...ev("reply"), ...over });
    it("leads the title with the project and the kind, since an OS toast has no eyebrow", () => {
        expect(osText(e({ label: "Finished", title: "Hỗ trợ LaTeX", body: "", meta: "arcterm" }))).toEqual({
            title: "[arcterm] Finished: Hỗ trợ LaTeX",
            body: "",
        });
    });
    it("keeps the body on the line below, without the project", () => {
        expect(osText(e({ label: "Needs you", title: "a", body: "Pick one", meta: "arcterm" }))).toEqual({
            title: "[arcterm] Needs you: a",
            body: "Pick one",
        });
    });
    it("has no brackets without a project", () => {
        expect(osText(e({ label: "Finished", title: "a", body: "", meta: undefined })).title).toBe("Finished: a");
    });
    it("puts the agent's answer below in place of the body", () => {
        expect(
            osText(e({ label: "Finished", title: "a", body: "task a", meta: "arcterm" }), "Done: tests pass.")
        ).toEqual({
            title: "[arcterm] Finished: a",
            body: "Done: tests pass.",
        });
    });
    it("leaves a summary's title alone", () => {
        expect(osText(e({ kind: "summary", label: "Needs you", title: "2 waiting on you" })).title).toBe(
            "2 waiting on you"
        );
    });
});

describe("toastOf", () => {
    it("gives an ask the question icon, its harness and a longer life", () => {
        const before = agent("a", "working", { agent: "claude", project: "arcterm" });
        const [e] = diffEvents(snap([before]), snap([{ ...before, state: "asking" }]));
        expect(toastOf(e)).toMatchObject({
            title: "agent a",
            eyebrow: { label: "Needs you", tone: "asking", icon: "ask", meta: "arcterm", runtime: "claude" },
            ttlMs: 15000,
        });
    });
    it("gives a finished turn the check icon and the default life", () => {
        const before = agent("a", "working");
        const [e] = diffEvents(snap([before]), snap([{ ...before, state: "idle" }]));
        const t = toastOf(e);
        expect(t.eyebrow?.icon).toBe("done");
        expect(t.ttlMs).toBeUndefined();
    });
    it("marks a decision and a summary by their own icons", () => {
        expect(toastOf({ ...ev("attention"), tone: "asking" }).eyebrow?.icon).toBe("decision");
        expect(toastOf({ ...ev("summary"), tone: "done" }).eyebrow?.icon).toBe("summary");
    });
});

describe("answerLine", () => {
    it("is the answer's first line with text", () => {
        expect(answerLine("\n\nShortcut done and documented.\n\n- Drop: it falls")).toBe(
            "Shortcut done and documented."
        );
    });
    it("drops markdown marks", () => {
        expect(answerLine("## **Done:** the `g w` shortcut opens the [peek](x.md)")).toBe(
            "Done: the g w shortcut opens the peek"
        );
        expect(answerLine("> - **Drop:** it falls")).toBe("Drop: it falls");
    });
    it("keeps only the first sentence", () => {
        expect(answerLine("Shortcut done and documented. Adding the changelog lines, then the tests.")).toBe(
            "Shortcut done and documented."
        );
        expect(answerLine("Done! Next up: tests.")).toBe("Done!");
    });
    it("does not end a sentence inside a version or a file name", () => {
        expect(answerLine("Built v0.15.4 from notifyevents.ts and installed it.")).toBe(
            "Built v0.15.4 from notifyevents.ts and installed it."
        );
    });
    it("cuts a long sentence at a word and marks it", () => {
        const line = answerLine("word ".repeat(60));
        expect(line.length).toBeLessThanOrEqual(81);
        expect(line.endsWith("…")).toBe(true);
        expect(line).not.toMatch(/\s…$/);
    });
    it("is empty for an empty answer", () => {
        expect(answerLine("")).toBe("");
        expect(answerLine("  \n ```\n")).toBe("");
    });
});

describe("diffEvents: a chunk that came due", () => {
    it("is told once, as Due, naming its initiative", () => {
        const due = { ...item("chunk-due:e1:m:2026-10-20", "chunk-due"), text: "m", source: "Nav rail" };
        const [e, ...rest] = diffEvents(snap([], []), snap([], [due]));
        expect(rest).toEqual([]);
        expect(e).toMatchObject({ kind: "attention", label: "Due", title: "m", body: "Nav rail" });
        expect(diffEvents(snap([], [due]), snap([], [due]))).toEqual([]);
    });
});

describe("diffEvents: a plan to review", () => {
    const plan = { ...item("plan-review:e1", "plan-review"), text: "2 proposed", source: "Nav rail" };
    it("is told once, as Plan to review, naming its initiative", () => {
        const [e, ...rest] = diffEvents(snap([], []), snap([], [plan]));
        expect(rest).toEqual([]);
        expect(e).toMatchObject({
            kind: "attention",
            label: "Plan to review",
            title: "2 proposed",
            body: "Nav rail",
            target: { kind: "attention", key: "plan-review:e1" },
        });
    });
    it("is not told again while its count moves under the same key", () => {
        const fewer = { ...plan, text: "1 proposed" };
        expect(diffEvents(snap([], [plan]), snap([], [fewer]))).toEqual([]);
    });
});

describe("diffEvents: a worker whose parent ended", () => {
    const orphan = {
        ...item("worker-orphan:tab-w", "worker-orphan"),
        text: "Its parent ended: the notes are in docs/notes.md",
        source: "Write the notes",
    };
    it("is told once, naming the worker with the first line of its answer as the title", () => {
        const [e, ...rest] = diffEvents(snap([], []), snap([], [orphan]));
        expect(rest).toEqual([]);
        expect(e).toMatchObject({
            kind: "attention",
            label: "Worker's parent ended",
            title: "Its parent ended: the notes are in docs/notes.md",
            body: "Write the notes",
            target: { kind: "attention", key: "worker-orphan:tab-w" },
            loud: true,
        });
        expect(diffEvents(snap([], [orphan]), snap([], [orphan]))).toEqual([]);
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each is told once when it is raised, naming its
// initiative; the source is the initiative's title and the text says what waits
describe("diffEvents: an initiative's conductor", () => {
    const initiative = (kind: string, text: string) => ({
        ...item(`${kind}:e1`, kind),
        text,
        source: "Nav rail",
    });
    it.each([
        ["initiative-checkin", "4 chunks, twice the 2 planned", "Check-in"],
        ["initiative-done", "Shipped the nav rail", "Initiative done"],
        ["initiative-review", "wave/init-e1 → main · 3 chunks · 4 files changed", "Initiative to review"],
    ])("tells %s once, naming the initiative as the body", (kind, text, label) => {
        const raised = initiative(kind, text);
        const [e, ...rest] = diffEvents(snap([], []), snap([], [raised]));
        expect(rest).toEqual([]);
        expect(e).toMatchObject({
            kind: "attention",
            label,
            title: text,
            body: "Nav rail",
            target: { kind: "attention", key: `${kind}:e1` },
            loud: true,
        });
        expect(diffEvents(snap([], [raised]), snap([], [raised]))).toEqual([]);
    });
    it("does not tell a pause: only the person's own Pause raises it", () => {
        expect(diffEvents(snap([], []), snap([], [initiative("initiative-paused", "Paused")]))).toEqual([]);
    });
    it("is not told again while its count moves under the same key", () => {
        const before = initiative("initiative-checkin", "4 chunks, twice the 2 planned");
        const after = { ...before, text: "5 chunks, twice the 2 planned" };
        expect(diffEvents(snap([], [before]), snap([], [after]))).toEqual([]);
    });
});

describe("diffEvents: a queued start that did not start", () => {
    it("is told once as a Decision, with the reason as the title and the plan as the body", () => {
        const blocked = {
            ...item("run-queue-blocked:q-1a2b", "run-queue-blocked"),
            text: "Did not start: Rail was held: dirty",
            source: "Learned additions",
            why: "Start now starts it anyway; Remove drops it from the queue.",
        };
        const [e, ...rest] = diffEvents(snap([], []), snap([], [blocked]));
        expect(rest).toEqual([]);
        expect(e).toMatchObject({
            kind: "attention",
            label: "Decision",
            title: "Did not start: Rail was held: dirty",
            body: "Learned additions",
            loud: true,
        });
        expect(diffEvents(snap([], [blocked]), snap([], [blocked]))).toEqual([]);
    });
});
