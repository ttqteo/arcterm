// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { PET_PX } from "./petsprite";
import {
    clearSpot,
    CRAWL_MIN_MS,
    CRAWL_STEP_MS,
    dropAt,
    FRAME_MS,
    HANG_DOWN_MS,
    HANG_EVERY,
    HANG_MIN_MS,
    HANG_UP_MS,
    homeFraction,
    homeX,
    HOP_LIFT_PX,
    initialWalker,
    keepOnFloor,
    nextTick,
    PASTIMES,
    placeAt,
    QUICK_REST_MAX_MS,
    QUICK_REST_MIN_MS,
    REST_MAX_MS,
    REST_MIN_MS,
    REST_POSES,
    restIn,
    SLEEP_AFTER_MS,
    slideFrom,
    startHang,
    STEP_PX,
    stepWalker,
    TARGET_MAX_PX,
    TARGET_MIN_PX,
    TIRED_FRAME_MS,
    type Ledge,
    type RestPose,
    type WalkerInput,
    type WalkerState,
    type WalkerStep,
} from "./petwalk";

const PX = 48;
const T0 = 1_000_000;
// travel: left edges 100..1252
const LEDGE: Ledge = { left: 100, right: 1300 };

function input(over: Partial<WalkerInput> = {}): WalkerInput {
    return {
        ledge: LEDGE,
        avoid: [],
        expression: "at-rest",
        posture: "none",
        speaking: false,
        peekOpen: false,
        dragging: false,
        reduce: false,
        lastActivityAt: T0,
        home: 0.5,
        hangs: false,
        staying: false,
        quick: false,
        ...over,
    };
}

function walker(over: Partial<WalkerState> = {}): WalkerState {
    return {
        name: "rest",
        x: 400,
        flip: false,
        target: null,
        frame: 0,
        due: T0,
        restPose: "stand",
        posture: "none",
        ...over,
    };
}

// mulberry32: a seeded rand, so a long walk is the same walk on every run
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const half = () => 0.5;
const tenth = () => 0.1;

function overlaps(x: number, avoid: readonly [number, number][]): boolean {
    return avoid.some(([a0, a1]) => x < a1 && x + PX > a0);
}

// Step the way the renderer does: again after each delayMs, until `done` or the walker goes still.
function drive(
    state: WalkerState,
    inp: WalkerInput | ((now: number) => WalkerInput),
    now: number,
    rand: () => number,
    done: (step: WalkerStep, now: number) => boolean,
    maxSteps = 5_000
): { step: WalkerStep; now: number; steps: WalkerStep[] } {
    const at = typeof inp === "function" ? inp : () => inp;
    const steps: WalkerStep[] = [];
    let step = stepWalker(state, at(now), now, rand);
    steps.push(step);
    for (let i = 0; i < maxSteps && !done(step, now) && step.delayMs != null; i++) {
        now += step.delayMs;
        step = stepWalker(step.state, at(now), now, rand);
        steps.push(step);
    }
    return { step, now, steps };
}

describe("the ledge", () => {
    it("keeps the whole span on the ledge across a long walk, in whole px, turning both ways", () => {
        const ledge = { left: 100.5, right: 700.25 };
        const rand = seeded(7);
        // never idle, so it keeps walking and resting rather than going to sleep
        const live = (now: number) => input({ ledge, lastActivityAt: now });
        const { steps } = drive(initialWalker(live(T0), T0, rand), live, T0, rand, () => false, 20_000);
        const flips = new Set<boolean>();
        for (const step of steps) {
            expect(step.x).toBeGreaterThanOrEqual(ledge.left);
            expect(step.x + PX).toBeLessThanOrEqual(ledge.right);
            expect(Number.isInteger(step.x)).toBe(true);
            if (step.state.name === "walk") {
                flips.add(step.flip);
            }
        }
        expect(flips).toEqual(new Set([true, false]));
    });

    it("turns at the right end: every walk from there heads left, mirrored", () => {
        for (let r = 0; r < 1; r += 0.05) {
            const inp = input({ home: 1 });
            const start = initialWalker(inp, T0, () => r);
            expect(start.x).toBe(1252);
            const { step } = drive(
                start,
                inp,
                T0,
                () => r,
                (s) => s.x !== 1252
            );
            expect(step.x).toBeLessThan(1252);
            expect(step.flip).toBe(true);
        }
    });

    it("turns at the left end: every walk from there heads right, unmirrored", () => {
        for (let r = 0; r < 1; r += 0.05) {
            const inp = input({ home: 0 });
            const start = initialWalker(inp, T0, () => r);
            expect(start.x).toBe(100);
            const { step } = drive(
                start,
                inp,
                T0,
                () => r,
                (s) => s.x !== 100
            );
            expect(step.x).toBeGreaterThan(100);
            expect(step.flip).toBe(false);
        }
    });

    it("pulls it back on when the ledge narrows under it", () => {
        const narrow = { left: 100, right: 600 };
        const step = stepWalker(walker({ name: "walk", x: 1100, target: 1200 }), input({ ledge: narrow }), T0, half);
        expect(step.x + PX).toBeLessThanOrEqual(narrow.right);
        expect(step.x).toBeGreaterThanOrEqual(narrow.left);
    });

    it("boots at home, walking", () => {
        const start = initialWalker(input({ home: 0.25 }), T0, half);
        const step = stepWalker(start, input({ home: 0.25 }), T0, half);
        expect(step.state.name).toBe("walk");
        expect(step.x).toBe(homeX(0.25, LEDGE));
        expect(step.pose).toBe("walk1");
        expect(step.delayMs).toBe(FRAME_MS);
    });
});

describe("targets", () => {
    const avoid: [number, number][] = [
        [300, 500],
        [800, 1000],
    ];

    it("lie 80-200 px away and never in an avoid span", () => {
        expect([TARGET_MIN_PX, TARGET_MAX_PX]).toEqual([80, 200]);
        for (let r = 0; r < 1; r += 0.01) {
            const inp = input({ avoid });
            const start = initialWalker(inp, T0, () => r);
            const target = start.target!;
            expect(Math.abs(target - start.x)).toBeGreaterThanOrEqual(80);
            expect(Math.abs(target - start.x)).toBeLessThanOrEqual(200);
            expect(overlaps(target, avoid), `target ${target} for r=${r}`).toBe(false);
            expect(target).toBeGreaterThanOrEqual(LEDGE.left);
            expect(target + PX).toBeLessThanOrEqual(LEDGE.right);
        }
    });

    it("fall back to the clear spot nearest home when none is clear 80-200 px away", () => {
        const ledge = { left: 0, right: 1200 };
        // clear left edges: 80..102 and 560..1152; home (0.3 → 346) sits on the second span, nearer its right side
        const blocks: [number, number][] = [
            [0, 80],
            [150, 560],
        ];
        const inp = input({ ledge, avoid: blocks, home: 0.3 });
        const step = stepWalker(walker({ name: "rest", x: 100, due: T0 }), inp, T0, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(560);
        expect(step.state.target).toBe(clearSpot(homeX(0.3, ledge), ledge, blocks));
    });

    it("is replaced by the clear spot nearest it when its spot becomes blocked mid-walk", () => {
        let step = stepWalker(walker({ name: "walk", x: 400, target: 700 }), input(), T0, half);
        expect(step.x).toBe(403);
        // a surface switch puts a terminal over the target: x in 633..759 is now blocked, 760 is nearest 700
        const blockedNow = input({ avoid: [[680, 760]] });
        step = stepWalker(step.state, blockedNow, T0 + FRAME_MS, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(760);
        expect(step.x).toBe(406);
        expect(step.delayMs).toBe(FRAME_MS);
        const { step: end } = drive(step.state, blockedNow, T0 + 2 * FRAME_MS, half, (s) => s.state.name !== "walk");
        expect(end.state.name).toBe("rest");
        expect(end.x).toBe(760);
        expect(overlaps(end.x, [[680, 760]])).toBe(false);
    });

    it("walks one cell per frame, alternating walk1 and walk2 every two frames", () => {
        let step = stepWalker(walker({ name: "walk", x: 400, target: 700, frame: 0 }), input(), T0, half);
        const poses = [step.pose];
        const xs = [step.x];
        for (let i = 1; i < 8; i++) {
            step = stepWalker(step.state, input(), T0 + i * FRAME_MS, half);
            poses.push(step.pose);
            xs.push(step.x);
        }
        expect(poses).toEqual(["walk1", "walk2", "walk2", "walk1", "walk1", "walk2", "walk2", "walk1"]);
        expect(xs).toEqual([403, 406, 409, 412, 415, 418, 421, 424]);
    });

    it("does not move on an early step, only reports the time left in the frame", () => {
        const first = stepWalker(walker({ name: "walk", x: 400, target: 700 }), input(), T0, half);
        const early = stepWalker(first.state, input(), T0 + 50, half);
        expect(early.x).toBe(first.x);
        expect(early.delayMs).toBe(FRAME_MS - 50);
    });
});

describe("hold", () => {
    const holds: [string, Partial<WalkerInput>][] = [
        ["a posture", { posture: "escalation" }],
        ["speaking", { speaking: true }],
        ["the peek", { peekOpen: true }],
        ["a drag", { dragging: true }],
    ];

    it.each(holds)("%s holds it still, delayMs null", (_label, over) => {
        const walking = stepWalker(walker({ name: "walk", x: 400, target: 700 }), input(), T0, half);
        // a posture hops first; step it out
        const { step, now } = drive(walking.state, input(over), T0 + FRAME_MS, half, () => false, 10);
        expect(step.delayMs).toBeNull();
        expect(step.x).toBe(walking.x);
        expect(step.lift).toBe(0);
        const later = stepWalker(step.state, input(over), now + 60_000, half);
        expect(later.delayMs).toBeNull();
        expect(later.x).toBe(walking.x);
        expect(later.state.name).toBe(over.dragging ? "dragged" : "hold");
    });

    it("stands with the posture's mark, and speaks while a bubble shows", () => {
        const held = (over: Partial<WalkerInput>) =>
            stepWalker(walker({ name: "hold", posture: over.posture ?? "none" }), input(over), T0, half);
        expect(held({ posture: "review-gate" })).toMatchObject({ pose: "stand", marks: ["gate"] });
        expect(held({ posture: "escalation" })).toMatchObject({ pose: "stand", marks: ["escalation"] });
        expect(held({ posture: "blocked-worker" })).toMatchObject({ pose: "stand", marks: ["blocked"] });
        expect(held({ speaking: true })).toMatchObject({ pose: "speak", marks: [] });
        expect(held({ peekOpen: true })).toMatchObject({ pose: "stand", marks: [] });
        expect(held({ posture: "escalation", speaking: true })).toMatchObject({ pose: "speak", marks: ["escalation"] });
    });

    it("dangles while dragged", () => {
        const step = stepWalker(walker({ name: "walk", x: 400, target: 700 }), input({ dragging: true }), T0, half);
        expect(step).toMatchObject({ pose: "dangle", delayMs: null, x: 400 });
        expect(step.state.name).toBe("dragged");
    });

    it("rests again once nothing holds it", () => {
        const step = stepWalker(walker({ name: "hold" }), input(), T0, half);
        expect(step.state.name).toBe("rest");
        expect(step.x).toBe(400);
    });

    it("hops in place when a posture arrives over a terminal, then walks off it and holds there", () => {
        const avoid: [number, number][] = [[380, 480]];
        const gate = input({ posture: "review-gate", avoid });
        const resting = walker({ name: "rest", x: 400, due: T0 + 8_000 });
        const { step, steps } = drive(resting, gate, T0, half, () => false);
        expect(steps[0]).toMatchObject({ x: 400, lift: HOP_LIFT_PX });
        expect(steps[0].state.name).toBe("hop");
        const names = steps.map((s) => s.state.name);
        expect(names).toContain("walk");
        // no hop after the walk starts, and no walk once it holds
        expect(names.slice(names.indexOf("walk"))).not.toContain("hop");
        expect(names.slice(names.indexOf("hold"))).toEqual(["hold"]);
        expect(steps.filter((s) => s.state.name === "walk").every((s) => s.marks.includes("gate"))).toBe(true);
        expect(step.state.name).toBe("hold");
        expect(step.delayMs).toBeNull();
        expect(step.x).toBe(clearSpot(400, LEDGE, avoid));
        expect(overlaps(step.x, avoid)).toBe(false);
    });

    // the peek is a panel you are working in: the creature it is anchored to stays put under it
    it("holds over a terminal in place while the peek is open", () => {
        const avoid: [number, number][] = [[380, 480]];
        const inp = input({ posture: "review-gate", avoid, peekOpen: true });
        const { step, steps } = drive(walker({ name: "rest", x: 400, due: T0 + 8_000 }), inp, T0, half, () => false);
        expect(steps.map((s) => s.state.name)).not.toContain("walk");
        expect(step.state.name).toBe("hold");
        expect(step.x).toBe(400);
    });

    // A bubble no longer pins it: a toast drawn over the pet hides the bubble with it, and a bubble over a terminal
    // covers its last lines. It walks off with the bubble following, and speaks from the clear spot.
    it.each([
        ["with a posture", { posture: "review-gate" }],
        ["with nothing else", {}],
    ] as [string, Partial<WalkerInput>][])("walks off a covered spot while speaking, %s", (_label, over) => {
        const avoid: [number, number][] = [[380, 480]];
        const inp = input({ avoid, speaking: true, ...over });
        const { step, steps } = drive(walker({ name: "rest", x: 400, due: T0 + 8_000 }), inp, T0, half, () => false);
        expect(steps.map((s) => s.state.name)).toContain("walk");
        expect(step.state.name).toBe("hold");
        expect(step.pose).toBe("speak");
        expect(step.x).toBe(clearSpot(400, LEDGE, avoid));
        expect(overlaps(step.x, avoid)).toBe(false);
    });

    it("walks off a terminal it was held over once nothing holds it", () => {
        const avoid: [number, number][] = [[380, 480]];
        const step = stepWalker(walker({ name: "hold", x: 400 }), input({ avoid }), T0, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(clearSpot(400, LEDGE, avoid));
        expect(overlaps(step.state.target!, avoid)).toBe(false);
    });
});

describe("rest", () => {
    it("returns the time left in it as delayMs, and walks again once that time passes", () => {
        const { step: arrived, now } = drive(
            walker({ name: "walk", x: 400, target: 430 }),
            input(),
            T0,
            tenth,
            (s) => s.state.name !== "walk"
        );
        expect(arrived.state.name).toBe("rest");
        expect(arrived.x).toBe(430);
        // rand 0.1: a tenth into 60-180 s, standing still
        expect(arrived.delayMs).toBe(72_000);
        expect(arrived.pose).toBe("stand");

        const mid = stepWalker(arrived.state, input(), now + 4_000, tenth);
        expect(mid.state.name).toBe("rest");
        expect(mid.delayMs).toBe(68_000);
        expect(mid.x).toBe(430);

        const end = stepWalker(mid.state, input(), now + 72_000, tenth);
        expect(end.state.name).toBe("walk");
        expect(end.delayMs).toBe(FRAME_MS);
    });

    it("lasts 60-180 s", () => {
        expect([REST_MIN_MS, REST_MAX_MS]).toEqual([60_000, 180_000]);
        const shortest = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => 0);
        expect(shortest.state.due - T0).toBe(REST_MIN_MS);
        const longest = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => 0.999_999);
        expect(longest.state.due - T0).toBeGreaterThan(REST_MAX_MS - 1);
        expect(longest.state.due - T0).toBeLessThanOrEqual(REST_MAX_MS);
    });

    // DEV pace (force({ quick: true })): the old 5-15 s, so a CDP step sees a rest end within seconds
    it("lasts 5-15 s when quick", () => {
        expect([QUICK_REST_MIN_MS, QUICK_REST_MAX_MS]).toEqual([5_000, 15_000]);
        const quick = input({ quick: true });
        const shortest = stepWalker(walker({ name: "walk", x: 400, target: 400 }), quick, T0, () => 0);
        expect(shortest.state.due - T0).toBe(QUICK_REST_MIN_MS);
        const longest = stepWalker(walker({ name: "walk", x: 400, target: 400 }), quick, T0, () => 0.999_999);
        expect(longest.state.due - T0).toBeGreaterThan(QUICK_REST_MAX_MS - 1);
        expect(longest.state.due - T0).toBeLessThanOrEqual(QUICK_REST_MAX_MS);
        // and still twice as long when tired
        const tired = stepWalker(
            walker({ name: "walk", x: 400, target: 400 }),
            input({ quick: true, expression: "tired" }),
            T0,
            () => 0
        );
        expect(tired.state.due - T0).toBe(2 * QUICK_REST_MIN_MS);
    });

    // force({ quick: true }) lands on a pet already mid-way through a 1-3 minute rest: that rest is cut short too
    it("is cut to the quick longest once quick is set, mid-rest", () => {
        const calm = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => 0.999_999);
        expect(calm.state.due - T0).toBeGreaterThan(QUICK_REST_MAX_MS * 10);

        const now = T0 + 1_000;
        const cut = stepWalker(calm.state, input({ quick: true }), now, half);
        expect(cut.state.name).toBe("rest");
        expect(cut.state.due).toBe(now + QUICK_REST_MAX_MS);
        expect(cut.delayMs).toBeLessThanOrEqual(QUICK_REST_MAX_MS);
        // another step does not push the end back out
        const again = stepWalker(cut.state, input({ quick: true }), now + 4_000, half);
        expect(again.state.due).toBe(now + QUICK_REST_MAX_MS);
        // and when it ends, it walks
        const end = stepWalker(again.state, input({ quick: true }), now + QUICK_REST_MAX_MS, half);
        expect(end.state.name).toBe("walk");
    });

    it("doubles the quick cut when tired, and never lengthens a rest already shorter", () => {
        const calm = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => 0.999_999);
        const tired = stepWalker(calm.state, input({ quick: true, expression: "tired" }), T0, half);
        expect(tired.state.due).toBe(T0 + 2 * QUICK_REST_MAX_MS);

        const short = walker({ name: "rest", x: 400, due: T0 + 3_000 });
        expect(stepWalker(short, input({ quick: true }), T0, half).state.due).toBe(T0 + 3_000);
    });

    it("is left at the calm length when not quick", () => {
        const calm = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => 0.999_999);
        expect(stepWalker(calm.state, input(), T0 + 1_000, half).state.due).toBe(calm.state.due);
    });

    it.each(REST_POSES.map((pose, i) => [pose, (i + 0.5) / REST_POSES.length] as const))(
        "is spent doing %s for rand %d",
        (pose, r) => {
            const step = stepWalker(walker({ name: "walk", x: 400, target: 400 }), input(), T0, () => r);
            expect(step.state.restPose).toBe(pose);
        }
    );

    it.each(Object.entries(PASTIMES))("loops %s's frames, stepping at each one", (name, pastime) => {
        const resting = walker({ name: "rest", x: 400, due: T0 + 10 * pastime!.frameMs, restPose: name as RestPose });
        const seen: string[] = [];
        let now = T0;
        while (now < resting.due) {
            const step = stepWalker(resting, input(), now, half);
            expect(step.state.name).toBe("rest");
            // never past a frame, and never past the rest's end
            expect(step.delayMs).toBeGreaterThan(0);
            expect(step.delayMs).toBeLessThanOrEqual(pastime!.frameMs);
            seen.push(step.pose);
            now += step.delayMs!;
        }
        expect(seen).toHaveLength(10);
        expect(new Set(seen)).toEqual(new Set(pastime!.frames));
        expect(seen[0]).not.toBe(seen[1]);
    });

    it("draws an early step in the frame already showing", () => {
        const resting = walker({ name: "rest", x: 400, due: T0 + 10 * PASTIMES.ball!.frameMs, restPose: "ball" });
        const a = stepWalker(resting, input(), T0 + 10, half);
        const b = stepWalker(resting, input(), T0 + 20, half);
        expect(b.pose).toBe(a.pose);
        expect(b.delayMs).toBe(a.delayMs! - 10);
    });

    it("rests tired, not at its pastime, when tired", () => {
        const resting = walker({ name: "rest", x: 400, due: T0 + 8_000, restPose: "music" });
        const step = stepWalker(resting, input({ expression: "tired" }), T0, half);
        expect(step.pose).toBe("tired");
        expect(step.delayMs).toBe(8_000);
    });

    it("leaves a spot a terminal opened over", () => {
        const resting = walker({ name: "rest", x: 400, due: T0 + 8_000 });
        const step = stepWalker(resting, input({ avoid: [[420, 600]] }), T0 + 1_000, half);
        expect(step.state.name).toBe("walk");
        expect(overlaps(step.state.target!, [[420, 600]])).toBe(false);
    });
});

describe("hang (Spider-Man)", () => {
    // a walk one step from its target, so the next step lands and starts a rest
    const arriving = () => walker({ name: "walk", x: 400, target: 400, due: T0 });
    const zero = () => 0;
    const hanging = input({ hangs: true });
    // with rand 0: crawl CRAWL_MIN_MS, hang HANG_MIN_MS
    const DUE = T0 + HANG_UP_MS + CRAWL_MIN_MS + HANG_MIN_MS + HANG_DOWN_MS;

    it("starts about one rest in HANG_EVERY when it can, going up first in dangle", () => {
        expect(HANG_EVERY).toBe(7);
        const step = stepWalker(arriving(), hanging, T0, zero);
        expect(step.state.restPose).toBe("hang");
        expect([step.hang, step.pose, step.delayMs]).toEqual(["up", "dangle", HANG_UP_MS]);
    });

    it("rests as before on a draw past one in seven", () => {
        const step = stepWalker(arriving(), hanging, T0, () => 0.5);
        expect(step.state.restPose).not.toBe("hang");
        expect(step.hang).toBeNull();
    });

    it("never hangs when it cannot, nor tired", () => {
        expect(stepWalker(arriving(), input(), T0, zero).hang).toBeNull();
        expect(stepWalker(arriving(), input({ hangs: true, expression: "tired" }), T0, zero).hang).toBeNull();
    });

    it("goes up, crawls a cell every CRAWL_STEP_MS toward the roomier side, hangs, comes down, walks on", () => {
        const s = startHang(walker({ x: 400 }), hanging, T0, zero);
        expect(s.due).toBe(DUE);
        const up = stepWalker(s, hanging, T0, half);
        expect([up.hang, up.pose]).toEqual(["up", "dangle"]);
        const crawl = stepWalker(up.state, hanging, T0 + HANG_UP_MS, half);
        expect([crawl.hang, crawl.x, crawl.delayMs]).toEqual(["crawl", 400, CRAWL_STEP_MS]);
        const on = stepWalker(crawl.state, hanging, T0 + HANG_UP_MS + 2 * CRAWL_STEP_MS, half);
        // 400 has more room to the right of LEDGE's travel (100..1252)
        expect([on.hang, on.x, on.flip]).toEqual(["crawl", 400 + 2 * STEP_PX, false]);
        const hang = stepWalker(on.state, hanging, T0 + HANG_UP_MS + CRAWL_MIN_MS, half);
        expect([hang.hang, hang.pose, hang.delayMs]).toEqual(["hang", "stand", HANG_MIN_MS]);
        const down = stepWalker(hang.state, hanging, DUE - HANG_DOWN_MS, half);
        expect([down.hang, down.pose, down.delayMs]).toEqual(["down", "dangle", HANG_DOWN_MS]);
        const after = stepWalker(down.state, hanging, DUE, half);
        expect(after.hang).toBeNull();
        expect(after.state.name).toBe("walk");
    });

    it("crawls left from near the right end, mirrored, and never off the ledge", () => {
        const s = startHang(walker({ x: 1250 }), hanging, T0, zero);
        let step = stepWalker(s, hanging, T0 + HANG_UP_MS, half);
        for (let t = T0 + HANG_UP_MS; t < T0 + HANG_UP_MS + CRAWL_MIN_MS; t += CRAWL_STEP_MS) {
            step = stepWalker(step.state, hanging, t, half);
            expect(step.x).toBeGreaterThanOrEqual(LEDGE.left);
            expect(step.x).toBeLessThanOrEqual(LEDGE.right - PX);
            expect(step.flip).toBe(true);
        }
        expect(step.x).toBeLessThan(1250);
    });

    it("comes down at once when it can no longer hang, and rests the rest of the time standing where it crawled to", () => {
        const s = startHang(walker({ x: 400 }), hanging, T0, zero);
        const mid = stepWalker(s, hanging, T0 + HANG_UP_MS + 4 * CRAWL_STEP_MS, half);
        const cut = stepWalker(mid.state, input({ hangs: false }), T0 + HANG_UP_MS + 4 * CRAWL_STEP_MS, half);
        expect([cut.hang, cut.pose, cut.state.name, cut.x]).toEqual([null, "stand", "rest", mid.x]);
        expect(cut.state.due).toBe(DUE);
    });

    it("idle mid-hang, plays the hang out and comes down before he sleeps, where the crawl left him", () => {
        const s = startHang(walker({ x: 400 }), hanging, T0, zero);
        // idle from just after the crawl ends
        const idle = input({ hangs: true, lastActivityAt: T0 + HANG_UP_MS + CRAWL_MIN_MS + 1_000 - SLEEP_AFTER_MS });
        const hang = stepWalker(s, idle, T0 + HANG_UP_MS + CRAWL_MIN_MS + 1_000, half);
        expect([hang.hang, hang.state.name]).toEqual(["hang", "rest"]);
        const down = stepWalker(hang.state, idle, DUE - HANG_DOWN_MS, half);
        expect(down.hang).toBe("down");
        const asleep = stepWalker(down.state, idle, DUE, half);
        expect([asleep.hang, asleep.state.name, asleep.x]).toEqual([null, "sleep", hang.x]);
    });

    it("comes down for a posture, an utterance, and for a drag", () => {
        const s = startHang(walker(), hanging, T0, zero);
        expect(stepWalker(s, input({ hangs: true, posture: "escalation" }), T0 + 1_000, half).hang).toBeNull();
        expect(stepWalker(s, input({ hangs: true, speaking: true }), T0 + 1_000, half).hang).toBeNull();
        const dragged = stepWalker(s, input({ hangs: true, dragging: true }), T0 + 1_000, half);
        expect([dragged.hang, dragged.pose]).toEqual([null, "dangle"]);
    });

    it("stays up when a terminal opens under the ledge: it is not on the ledge", () => {
        const s = startHang(walker({ x: 400 }), hanging, T0, zero);
        const step = stepWalker(
            s,
            input({ hangs: true, avoid: [[300, 900]] }),
            T0 + HANG_UP_MS + CRAWL_MIN_MS + 1_000,
            half
        );
        expect(step.hang).toBe("hang");
    });
});

// the DEV force that shows each rest pose on demand (Task 5 Step 7, Task 7's CDP steps)
describe("restIn", () => {
    // the quick longest (15 s), not the calm one: a CDP step holds the pose for seconds, not minutes
    it.each(REST_POSES)("rests now in %s, for the quick longest rest, where it stands", (pose) => {
        const s = restIn(walker({ name: "walk", x: 400, target: 900 }), pose, T0);
        expect([s.name, s.restPose, s.x, s.target, s.due]).toEqual(["rest", pose, 400, null, T0 + QUICK_REST_MAX_MS]);
        expect(stepWalker(s, input(), T0, half).state.name).toBe("rest");
    });
});

// the DEV force({ at }) that puts the pet away from home so a step can watch it walk back
describe("placeAt", () => {
    it("rests it there, clamped to the ledge", () => {
        const s = placeAt(walker({ name: "walk", x: 400, target: 900 }), 300, LEDGE, T0);
        expect([s.name, s.x, s.target, s.restPose]).toEqual(["rest", 300, null, "stand"]);
        expect(s.due).toBe(T0 + QUICK_REST_MAX_MS);
        expect(placeAt(walker(), -50, LEDGE, T0).x).toBe(100);
        expect(placeAt(walker(), 5_000, LEDGE, T0).x).toBe(1252);
        expect(Number.isInteger(placeAt(walker(), 300.6, LEDGE, T0).x)).toBe(true);
    });
});

describe("hop", () => {
    it("hops once, two frames lifted two cells, when a posture arrives, and not while it stands", () => {
        const gate = input({ posture: "review-gate" });
        const resting = walker({ name: "rest", x: 400, due: T0 + 8_000 });

        const first = stepWalker(resting, gate, T0, half);
        expect(first).toMatchObject({ pose: "stand", marks: ["gate"], lift: HOP_LIFT_PX, delayMs: FRAME_MS, x: 400 });
        expect(first.state.name).toBe("hop");
        expect(HOP_LIFT_PX).toBe(6);

        const second = stepWalker(first.state, gate, T0 + FRAME_MS, half);
        expect(second).toMatchObject({ lift: HOP_LIFT_PX, delayMs: FRAME_MS, x: 400 });
        expect(second.state.name).toBe("hop");

        const landed = stepWalker(second.state, gate, T0 + 2 * FRAME_MS, half);
        expect(landed).toMatchObject({ pose: "stand", marks: ["gate"], lift: 0, delayMs: null, x: 400 });
        expect(landed.state.name).toBe("hold");

        // standing: stepped again and again, it never hops
        let step = landed;
        for (let i = 1; i <= 5; i++) {
            step = stepWalker(step.state, gate, T0 + i * 60_000, half);
            expect(step.state.name).toBe("hold");
            expect(step.lift).toBe(0);
        }

        // a different posture is a new arrival
        const escalated = stepWalker(step.state, input({ posture: "escalation" }), T0 + 400_000, half);
        expect(escalated.state.name).toBe("hop");
    });

    it("does not hop at boot for a posture already standing", () => {
        const gate = input({ posture: "review-gate" });
        const step = stepWalker(initialWalker(gate, T0, half), gate, T0, half);
        expect(step.state.name).toBe("hold");
        expect(step.lift).toBe(0);
    });
});

describe("tired", () => {
    function pxIn(ms: number, inp: WalkerInput): { px: number; delays: (number | null)[] } {
        const start = walker({ name: "walk", x: 200, target: 1200 });
        const { steps } = drive(start, inp, T0, half, (_s, now) => now >= T0 + ms);
        const last = steps[steps.length - 1];
        return { px: last.x - 200, delays: steps.slice(0, -1).map((s) => s.delayMs) };
    }

    it("walks at half speed, one cell every 250 ms", () => {
        const brisk = pxIn(2_000, input());
        const tired = pxIn(2_000, input({ expression: "tired" }));
        expect(brisk.px).toBe(48 + 3);
        expect(tired.px).toBe(24 + 3);
        expect(new Set(brisk.delays)).toEqual(new Set([FRAME_MS]));
        expect(new Set(tired.delays)).toEqual(new Set([TIRED_FRAME_MS]));
    });

    it("rests twice as long, in tired with the sweat drop", () => {
        const step = stepWalker(
            walker({ name: "walk", x: 400, target: 400 }),
            input({ expression: "tired" }),
            T0,
            half
        );
        expect(step.state.name).toBe("rest");
        // rand 0.5: halfway through 60-180 s is 120 s, doubled
        expect(step.delayMs).toBe(240_000);
        expect(step.pose).toBe("tired");
        expect(step.marks).toEqual(["drop"]);
    });

    // only the quota wears the tired look: a full RAM is a peek line (petcondition.ts)
    it("does not rest tired when the RAM is full", () => {
        const step = stepWalker(
            walker({ name: "walk", x: 400, target: 400 }),
            input({ expression: "ram-full" }),
            T0,
            half
        );
        expect(step.pose).not.toBe("tired");
        expect(step.marks).not.toContain("drop");
    });

    it("walks in walk poses, without the drop", () => {
        const step = stepWalker(
            walker({ name: "walk", x: 400, target: 700 }),
            input({ expression: "tired" }),
            T0,
            half
        );
        expect(step.pose).toBe("walk1");
        expect(step.marks).toEqual([]);
    });
});

describe("sleep", () => {
    const idleAt = T0 - SLEEP_AFTER_MS;

    it("does not sleep a moment before 10 idle minutes", () => {
        const step = stepWalker(walker({ name: "rest", due: T0 }), input({ lastActivityAt: idleAt + 1 }), T0, half);
        expect(step.state.name).toBe("walk");
    });

    it("sleeps after 10 idle minutes, where it stands when that spot is clear", () => {
        const step = stepWalker(walker({ name: "rest", x: 400, due: T0 }), input({ lastActivityAt: idleAt }), T0, half);
        expect(step).toMatchObject({ pose: "sleep", marks: ["z"], x: 400, delayMs: null });
        expect(step.state.name).toBe("sleep");
    });

    it("walks off a terminal to sleep at the clear spot nearest it", () => {
        const avoid: [number, number][] = [[380, 500]];
        const inp = input({ avoid, lastActivityAt: idleAt });
        const { step } = drive(walker({ name: "hold", x: 400 }), inp, T0, half, (s) => s.state.name === "sleep");
        expect(step.state.name).toBe("sleep");
        expect(step.x).toBe(clearSpot(400, LEDGE, avoid));
        expect(overlaps(step.x, avoid)).toBe(false);
        expect(step.delayMs).toBeNull();
    });

    it("lies down mid-walk when idleness comes over a clear spot", () => {
        const step = stepWalker(
            walker({ name: "walk", x: 400, target: 700 }),
            input({ lastActivityAt: idleAt }),
            T0,
            half
        );
        // 400 is clear, so it lies down right there
        expect(step.state.name).toBe("sleep");
        expect(step.x).toBe(400);
    });

    it("wakes for a posture, hopping into its hold", () => {
        const asleep = walker({ name: "sleep", x: 400 });
        const step = stepWalker(asleep, input({ posture: "blocked-worker", lastActivityAt: idleAt }), T0, half);
        expect(step.state.name).toBe("hop");
        expect(step.marks).toEqual(["blocked"]);
    });

    it("wakes for activity, to a rest where it slept", () => {
        const asleep = walker({ name: "sleep", x: 400 });
        const step = stepWalker(asleep, input({ lastActivityAt: T0 }), T0, half);
        expect(step.state.name).toBe("rest");
        expect(step.x).toBe(400);
    });
});

describe("reduced motion", () => {
    const avoid: [number, number][] = [[650, 720]];

    it("never walks or hops, standing at the clear spot nearest home", () => {
        const inp = input({ reduce: true, avoid, home: 0.5 });
        const home = homeX(0.5, LEDGE);
        expect(overlaps(home, avoid)).toBe(true);
        const spot = clearSpot(home, LEDGE, avoid);
        expect(overlaps(spot, avoid)).toBe(false);

        let step = stepWalker(initialWalker(inp, T0, half), inp, T0, half);
        expect(step.x).toBe(spot);
        const scenes: Partial<WalkerInput>[] = [
            {},
            { expression: "tired" },
            { posture: "escalation" },
            { posture: "review-gate", speaking: true },
            { peekOpen: true },
            { lastActivityAt: T0 - SLEEP_AFTER_MS },
            {},
        ];
        let now = T0;
        for (const over of scenes) {
            for (let i = 0; i < 4; i++) {
                now += 30_000;
                step = stepWalker(step.state, { ...inp, ...over }, now, half);
                expect(["walk", "hop"]).not.toContain(step.state.name);
                expect(step.x).toBe(spot);
                expect(step.delayMs).toBeNull();
                expect(step.lift).toBe(0);
            }
        }
    });

    it("still changes pose and marks", () => {
        const inp = input({ reduce: true });
        const start = initialWalker(inp, T0, half);
        expect(stepWalker(start, inp, T0, half)).toMatchObject({ pose: "stand", marks: [] });
        expect(stepWalker(start, { ...inp, expression: "tired" }, T0, half)).toMatchObject({
            pose: "tired",
            marks: ["drop"],
        });
        expect(stepWalker(start, { ...inp, posture: "escalation" }, T0, half)).toMatchObject({
            pose: "stand",
            marks: ["escalation"],
        });
        expect(stepWalker(start, { ...inp, speaking: true }, T0, half)).toMatchObject({ pose: "speak" });
        expect(stepWalker(start, { ...inp, lastActivityAt: T0 - SLEEP_AFTER_MS }, T0, half)).toMatchObject({
            pose: "sleep",
            marks: ["z"],
        });
    });

    it("stands on a span, at home, only when every spot is blocked", () => {
        const inp = input({ reduce: true, avoid: [[0, 2000]], home: 0.5 });
        const step = stepWalker(initialWalker(inp, T0, half), inp, T0, half);
        expect(step.x).toBe(homeX(0.5, LEDGE));
    });

    it("places a drop at the clear spot nearest it, without walking", () => {
        const inp = input({ reduce: true, avoid, home: homeFraction(660, LEDGE) });
        const step = stepWalker(walker({ name: "dragged", x: 300 }), inp, T0, half);
        expect(step.x).toBe(clearSpot(660, LEDGE, avoid));
        expect(step.state.name).toBe("rest");
        expect(step.delayMs).toBeNull();
    });
});

describe("home", () => {
    it("keeps its relative position across ledges of different widths", () => {
        const wide = { left: 0, right: 1048 }; // travel 0..1000
        const narrow = { left: 200, right: 748 }; // travel 200..700
        expect(homeX(homeFraction(250, wide), narrow)).toBe(325);
        expect(homeX(homeFraction(1000, wide), narrow)).toBe(700);
        expect(homeX(homeFraction(0, wide), narrow)).toBe(200);
        expect(homeFraction(250, wide)).toBeCloseTo(homeFraction(325, narrow), 10);
    });

    it("round-trips every whole-px left edge on one ledge", () => {
        const ledge = { left: 56.5, right: 1373.25 };
        for (let x = 57; x <= 1325; x++) {
            expect(homeX(homeFraction(x, ledge), ledge)).toBe(x);
        }
    });

    it("keeps an out-of-range fraction on the ledge", () => {
        expect(homeX(-1, LEDGE)).toBe(100);
        expect(homeX(2, LEDGE)).toBe(1252);
        expect(homeFraction(-500, LEDGE)).toBe(0);
        expect(homeFraction(5_000, LEDGE)).toBe(1);
    });

    it("lands a released drag at the drop it persisted as home", () => {
        const dropX = dropAt(800, LEDGE);
        const inp = input({ home: homeFraction(dropX, LEDGE) });
        const step = stepWalker(walker({ name: "dragged", x: 300 }), inp, T0, half);
        expect(step.x).toBe(dropX);
        expect(step.x + PX / 2).toBe(800);
        expect(step.state.name).toBe("rest");
        expect(step.pose).not.toBe("dangle");
    });

    it("walks off a drop onto a terminal, but shows the landing first", () => {
        const avoid: [number, number][] = [[700, 900]];
        const dropX = dropAt(800, LEDGE);
        const inp = input({ avoid, home: homeFraction(dropX, LEDGE) });
        const step = stepWalker(walker({ name: "dragged", x: 300 }), inp, T0, half);
        expect(step.x).toBe(dropX);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(clearSpot(dropX, LEDGE, avoid));
    });
});

// pet stay put: it rests and sleeps as ever, but never walks anywhere except home (the clear spot nearest it)
describe("staying", () => {
    const HOME = homeX(0.5, LEDGE); // 676
    const MIN = 60_000;
    // awake the whole time, so only the rests and the walks are under test
    const awake =
        (over: Partial<WalkerInput> = {}) =>
        (now: number) =>
            input({ staying: true, lastActivityAt: now, ...over });
    const atHome = (over: Partial<WalkerState> = {}) => walker({ name: "rest", x: HOME, due: T0 + 5_000, ...over });

    it("never walks anywhere but home when a rest ends, minute after minute", () => {
        const rand = seeded(11);
        const { steps } = drive(atHome(), awake(), T0, rand, (_s, now) => now >= T0 + 30 * MIN, 100_000);
        expect(steps.length).toBeGreaterThan(1_000);
        expect(steps.every((s) => s.x === HOME)).toBe(true);
        expect(steps.some((s) => s.state.name === "walk")).toBe(false);
        // it kept resting, with its pastimes, not freezing
        expect(new Set(steps.map((s) => s.state.restPose)).size).toBeGreaterThan(2);
    });

    it("starts a rest again at the end of one, rather than a walk in place", () => {
        const end = stepWalker(atHome({ due: T0 }), awake()(T0), T0, half);
        expect(end.state.name).toBe("rest");
        expect(end.state.due).toBe(T0 + REST_MIN_MS + 0.5 * (REST_MAX_MS - REST_MIN_MS));
        expect(end.x).toBe(HOME);
    });

    it("walks home on the very next step when it is resting away from a clear home", () => {
        const away = walker({ name: "rest", x: 300, due: T0 + 100_000 });
        const step = stepWalker(away, awake()(T0 + 1_000), T0 + 1_000, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(HOME);
        expect(step.delayMs).toBe(FRAME_MS);
        // and it gets there, and rests there
        const { step: arrived } = drive(step.state, awake(), T0 + 1_000, half, (s) => s.state.name === "rest");
        expect(arrived.x).toBe(HOME);
        expect(arrived.state.name).toBe("rest");
    });

    it("turns a walk elsewhere toward home", () => {
        const roaming = walker({ name: "walk", x: 300, target: 500, due: T0 });
        const step = stepWalker(roaming, awake()(T0), T0, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(HOME);
        expect(step.flip).toBe(false);
        // from the right of home, it turns around
        const back = stepWalker(walker({ name: "walk", x: 900, target: 1100, due: T0 }), awake()(T0), T0, half);
        expect(back.state.target).toBe(HOME);
        expect(back.flip).toBe(true);
    });

    it("roams as before when not staying: a rest away from home does not go home", () => {
        const away = walker({ name: "rest", x: 300, due: T0 + 100_000 });
        const step = stepWalker(away, input({ lastActivityAt: T0 + 1_000 }), T0 + 1_000, half);
        expect(step.state.name).toBe("rest");
        expect(step.x).toBe(300);
    });

    it("steps aside to the nearest clear spot when a toast covers home, rests there, and walks home when it goes", () => {
        const toast: [number, number][] = [[650, 720]];
        const aside = clearSpot(HOME, LEDGE, toast);
        expect(aside).not.toBe(HOME);
        expect(overlaps(aside, toast)).toBe(false);

        const covered = stepWalker(atHome({ due: T0 + 100_000 }), awake({ avoid: toast })(T0), T0, half);
        expect(covered.state.name).toBe("walk");
        expect(covered.state.target).toBe(aside);

        // it rests there, and a rest ending under the same toast never takes it anywhere else
        const { steps } = drive(
            covered.state,
            awake({ avoid: toast }),
            T0,
            seeded(5),
            (_s, now) => now >= T0 + 10 * MIN,
            100_000
        );
        const settled = steps.filter((s) => s.state.name !== "walk");
        expect(settled.length).toBeGreaterThan(100);
        expect(settled.every((s) => s.x === aside)).toBe(true);
        expect(steps.filter((s) => s.state.name === "walk").every((s) => s.state.target === aside)).toBe(true);

        // the toast goes: it walks home at once, not when the rest ends
        const rest = settled[settled.length - 1];
        const gone = stepWalker(rest.state, awake()(T0 + 10 * MIN), T0 + 10 * MIN, half);
        expect(gone.state.name).toBe("walk");
        expect(gone.state.target).toBe(HOME);
        const { step: home } = drive(gone.state, awake(), T0 + 10 * MIN, half, (s) => s.state.name === "rest");
        expect(home.x).toBe(HOME);
    });

    it("goes home when it wakes, and sleeps where it is until then", () => {
        const asleep = walker({ name: "sleep", x: 300 });
        const idle = awake({ lastActivityAt: T0 - SLEEP_AFTER_MS })(T0);
        const still = stepWalker(asleep, idle, T0, half);
        expect([still.state.name, still.x, still.delayMs]).toEqual(["sleep", 300, null]);

        const woke = stepWalker(asleep, awake()(T0), T0, half);
        expect(woke.state.name).toBe("walk");
        expect(woke.state.target).toBe(HOME);
        const { step } = drive(woke.state, awake(), T0, half, (s) => s.state.name !== "walk");
        expect([step.state.name, step.x]).toEqual(["rest", HOME]);
    });

    it("still sleeps after 10 idle minutes, at home", () => {
        const step = stepWalker(
            atHome({ due: T0 + 100_000 }),
            awake({ lastActivityAt: T0 - SLEEP_AFTER_MS })(T0),
            T0,
            half
        );
        expect([step.state.name, step.x, step.pose, step.delayMs]).toEqual(["sleep", HOME, "sleep", null]);
    });

    it("walks home after a hold ends, where it had stood aside", () => {
        const step = stepWalker(walker({ name: "hold", x: 300 }), awake()(T0), T0, half);
        expect(step.state.name).toBe("walk");
        expect(step.state.target).toBe(HOME);
    });

    it("holds where it is while a bubble, a posture or the peek holds it, then goes home", () => {
        const away = walker({ name: "rest", x: 300, due: T0 + 100_000 });
        const held = stepWalker(away, awake({ speaking: true })(T0), T0, half);
        expect([held.state.name, held.x, held.delayMs]).toEqual(["hold", 300, null]);
        const free = stepWalker(held.state, awake()(T0 + 1_000), T0 + 1_000, half);
        expect(free.state.target).toBe(HOME);
    });

    it("boots standing at home, resting, rather than walking off", () => {
        const inp = awake({ home: 0.25 })(T0);
        const start = initialWalker(inp, T0, half);
        expect(start.x).toBe(homeX(0.25, LEDGE));
        expect(start.name).toBe("rest");
        const { steps } = drive(
            start,
            awake({ home: 0.25 }),
            T0,
            seeded(2),
            (_s, now) => now >= T0 + 20 * MIN,
            100_000
        );
        expect(steps.every((s) => s.x === homeX(0.25, LEDGE) && s.state.name !== "walk")).toBe(true);
    });

    it("boots at the clear spot nearest home when something covers it", () => {
        const toast: [number, number][] = [[650, 720]];
        const inp = awake({ avoid: toast })(T0);
        const start = initialWalker(inp, T0, half);
        const { step } = drive(
            start,
            awake({ avoid: toast }),
            T0,
            half,
            (s) => s.state.name === "rest" && s.x !== HOME
        );
        expect(step.x).toBe(clearSpot(HOME, LEDGE, toast));
    });

    it("lands a drop at the new home and never walks off it afterwards", () => {
        const dropX = dropAt(900, LEDGE);
        const newHome = homeFraction(dropX, LEDGE);
        // held in the hand: still
        const held = stepWalker(atHome(), input({ staying: true, dragging: true, lastActivityAt: T0 }), T0, half);
        expect(held.state.name).toBe("dragged");
        // let go: home is the drop, and that is where it lands
        const landed = stepWalker(held.state, input({ staying: true, home: newHome, lastActivityAt: T0 }), T0, half);
        expect(landed.x).toBe(dropX);
        expect(landed.state.name).toBe("rest");
        // and for the next half hour it never moves
        const { steps } = drive(
            landed.state,
            awake({ home: newHome }),
            T0,
            seeded(9),
            (_s, now) => now >= T0 + 30 * MIN,
            100_000
        );
        expect(steps.every((s) => s.x === dropX && s.state.name !== "walk")).toBe(true);
    });

    it("does not move under reduced motion either, but at home", () => {
        const step = stepWalker(walker({ x: 300 }), awake({ reduce: true })(T0), T0, half);
        expect([step.x, step.delayMs]).toEqual([HOME, null]);
    });

    describe("Spider-Man's hang", () => {
        const zero = () => 0;
        const hanging = (now = T0) => awake({ hangs: true })(now);
        const DUE = T0 + HANG_UP_MS + HANG_MIN_MS + HANG_DOWN_MS;

        it("skips the crawl: it goes up, hangs, and comes down where it went up", () => {
            const s = startHang(atHome(), hanging(), T0, zero);
            expect(s.hang).toMatchObject({ crawlMs: 0, x0: HOME });
            expect(s.due).toBe(DUE);
            const phases: (string | null)[] = [];
            let step = stepWalker(s, hanging(), T0, half);
            for (let now = T0; now < DUE && step.delayMs != null; now += step.delayMs) {
                step = stepWalker(step.state, hanging(now), now, half);
                phases.push(step.hang);
                expect(step.x).toBe(HOME);
            }
            expect(phases).toContain("up");
            expect(phases).toContain("hang");
            expect(phases).toContain("down");
            expect(phases).not.toContain("crawl");
            const after = stepWalker(step.state, hanging(DUE), DUE, half);
            expect([after.hang, after.x, after.state.name]).toEqual([null, HOME, "rest"]);
        });

        it("hangs it out where it is when staying began mid-hang, then walks home", () => {
            // began roaming, crawling away from home
            const roaming = startHang(walker({ x: 400 }), input({ hangs: true }), T0, zero);
            expect(roaming.hang!.crawlMs).toBeGreaterThan(0);
            const mid = stepWalker(roaming, hanging(T0 + HANG_UP_MS + 1_000), T0 + HANG_UP_MS + 1_000, half);
            expect(mid.hang).not.toBeNull();
            expect(mid.state.name).toBe("rest");
            const end = stepWalker(mid.state, hanging(roaming.due), roaming.due, half);
            expect(end.state.name).toBe("walk");
            expect(end.state.target).toBe(HOME);
        });

        it("still crawls when roaming", () => {
            const s = startHang(walker({ x: 400 }), input({ hangs: true }), T0, zero);
            expect(s.hang!.crawlMs).toBeGreaterThanOrEqual(CRAWL_MIN_MS);
        });
    });
});

describe("dropAt", () => {
    it("centres the sprite on the pointer", () => {
        expect(dropAt(500, LEDGE)).toBe(476);
        expect(dropAt(500.4, LEDGE) + PX / 2).toBeCloseTo(500.4, 0);
    });

    it("clamps to the ledge", () => {
        expect(dropAt(0, LEDGE)).toBe(100);
        expect(dropAt(110, LEDGE)).toBe(100);
        expect(dropAt(5_000, LEDGE)).toBe(1252);
        expect(dropAt(1290, LEDGE)).toBe(1252);
    });
});

describe("clearSpot", () => {
    const avoid: [number, number][] = [[400, 500]]; // blocks left edges 353..499

    it("is the target when the target is clear", () => {
        expect(clearSpot(200, LEDGE, avoid)).toBe(200);
        // flush against the span on either side is clear
        expect(clearSpot(352, LEDGE, avoid)).toBe(352);
        expect(clearSpot(500, LEDGE, avoid)).toBe(500);
    });

    it("is the nearest clear left edge when the target is blocked", () => {
        expect(clearSpot(380, LEDGE, avoid)).toBe(352);
        expect(clearSpot(470, LEDGE, avoid)).toBe(500);
    });

    it("is the target when nothing is clear", () => {
        expect(clearSpot(600, LEDGE, [[0, 5_000]])).toBe(600);
    });

    it("stays on the ledge", () => {
        expect(clearSpot(-50, LEDGE, [])).toBe(100);
        expect(clearSpot(110, LEDGE, [[90, 160]])).toBe(160);
    });
});

describe("nextTick", () => {
    it("is null while hidden, else the delay", () => {
        expect(nextTick(FRAME_MS, true)).toBeNull();
        expect(nextTick(10_000, true)).toBeNull();
        expect(nextTick(FRAME_MS, false)).toBe(FRAME_MS);
        expect(nextTick(null, false)).toBeNull();
    });
});

describe("slideFrom", () => {
    // the ledge narrowed under it (a tab or the usage grew in Float): drawn at once, it jumped
    it("slides back the whole way when the walker moved it more than a step without walking", () => {
        expect(slideFrom({ x: 400, name: "rest" }, 260)).toBe(140);
        expect(slideFrom({ x: 100, name: "sleep" }, 180)).toBe(-80);
    });
    it("leaves a walk step and a landing within a step alone", () => {
        expect(slideFrom({ x: 400, name: "walk" }, 400 - STEP_PX)).toBe(0);
        expect(slideFrom({ x: 400, name: "rest" }, 400)).toBe(0);
    });
    it("never slides a drop, which is placed where the pointer let go", () =>
        expect(slideFrom({ x: 400, name: "dragged" }, 100)).toBe(0));
    it("has nothing to slide from on the first frame", () => expect(slideFrom(null, 300)).toBe(0));
});

// The window's bottom edge on Agent, as the Final measured it (2026-12-16, 1455x864): no footer under the terminal any
// more, so the ledge is the window's bottom (78..1447) and the .xterm, which runs to the window's bottom, and the composer
// above it cover everything right of the rail's gutter. The one clear spot is left edges 78..314.
describe("the window's bottom edge on Agent: a terminal over all of it but the left end", () => {
    const AGENT: Ledge = { left: 78, right: 1447 };
    const COVERED: [number, number][] = [
        [362, 1453.5],
        [1118.5, 1438.5],
    ];
    const CLEAR_END = 314;
    const agent = (over: Partial<WalkerInput> = {}) => input({ ledge: AGENT, avoid: COVERED, quick: true, ...over });

    it("has one clear stretch, 78..314", () => {
        expect(clearSpot(1243, AGENT, COVERED)).toBe(CLEAR_END);
        expect(clearSpot(100, AGENT, COVERED)).toBe(100);
        expect(clearSpot(315, AGENT, COVERED)).toBe(CLEAR_END);
    });

    it("walks off a blocked spot at its normal pace, both walk poses showing, and rests on the clear one", () => {
        // the Final's walker: at 1243, on the terminal, walking (step 3 saw 3px in a second and only walk2)
        const start = walker({ name: "walk", x: 1243, target: 1300, due: T0 });
        const { step, now, steps } = drive(start, agent(), T0, half, (s) => s.state.name === "rest");

        expect(step.state.name).toBe("rest");
        expect(step.x).toBe(CLEAR_END);
        expect(overlaps(step.x, COVERED)).toBe(false);

        // a cell every frame, never faster or slower: the first second is 8 frames from the first
        for (let i = 1; i < steps.length - 1; i++) {
            expect(steps[i - 1].x - steps[i].x).toBe(STEP_PX);
        }
        expect(steps[0].x - steps[8].x).toBe(8 * STEP_PX);
        const firstSecond = steps.filter((_, i) => i * FRAME_MS <= 1000).map((s) => s.pose);
        expect(firstSecond).toContain("walk1");
        expect(firstSecond).toContain("walk2");
        expect(steps.slice(0, 9).every((s) => s.state.flip)).toBe(true);

        // 929 px at 24 px/s: about 39 s, which is why a step that starts here is started on a clear spot instead
        expect(now - T0).toBe(Math.ceil((1243 - CLEAR_END) / STEP_PX - 1) * FRAME_MS);
        expect(now - T0).toBeLessThan(40_000);
    });

    it("boots at its home on the terminal and walks to the clear stretch the same way", () => {
        const booted = initialWalker(agent({ home: 0.9 }), T0, half);
        expect(booted.name).toBe("walk");
        expect(booted.target).toBe(CLEAR_END);
        const { step } = drive(booted, agent({ home: 0.9 }), T0, half, (s) => s.state.name === "rest");
        expect(step.state.name).toBe("rest");
        expect(step.x).toBe(CLEAR_END);
    });

    it("roams inside the clear stretch once there, turning both ways, never resting on the terminal", () => {
        const seen = new Set<boolean>();
        const rests: number[] = [];
        let state = walker({ name: "rest", x: CLEAR_END, due: T0 });
        let now = T0;
        const rand = seeded(11);
        for (let i = 0; i < 6_000; i++) {
            const step = stepWalker(state, agent(), now, rand);
            if (step.state.name === "walk") {
                seen.add(step.state.flip);
            }
            if (step.state.name === "rest" && state.name !== "rest") {
                rests.push(step.x);
            }
            expect(overlaps(step.x, COVERED) && step.state.name === "rest").toBe(false);
            state = step.state;
            if (step.delayMs == null) {
                break;
            }
            now += step.delayMs;
        }
        expect(rests.length).toBeGreaterThan(3);
        expect(rests.every((x) => x >= 78 && x <= CLEAR_END)).toBe(true);
        expect([...seen].sort()).toEqual([false, true]);
    });

    it("takes a forced posture only once it stands clear: off the terminal first, then the hop and the mark", () => {
        const onTerminal = walker({ name: "rest", x: 1243, due: T0 + 60_000 });
        const first = stepWalker(onTerminal, agent({ posture: "review-gate" }), T0, half);
        // the arrival is a hop in place, then the walk off the span
        expect(first.state.name).toBe("hop");
        const { step, now } = drive(
            first.state,
            agent({ posture: "review-gate" }),
            T0,
            half,
            (s) => s.state.name === "hold"
        );
        expect(step.state.name).toBe("hold");
        expect(step.x).toBe(CLEAR_END);
        expect(step.pose).toBe("stand");
        expect(step.marks).toEqual(["gate"]);
        expect(now - T0).toBeLessThan(40_000);
    });

    it("takes every forced state at once on the clear stretch (steps 5, 12, 16 to 18 stand there)", () => {
        const at = walker({ name: "rest", x: 200, due: T0 + 60_000, restPose: "stand" });
        const hop = stepWalker(at, agent({ posture: "escalation" }), T0, half);
        expect(hop.state.name).toBe("hop");
        expect(hop.x).toBe(200);
        const held = drive(hop.state, agent({ posture: "escalation" }), T0, half, (s) => s.state.name === "hold");
        expect(held.step.x).toBe(200);
        expect(held.step.marks).toEqual(["escalation"]);
        expect(held.now - T0).toBe(2 * FRAME_MS);

        const speaking = stepWalker(at, agent({ speaking: true }), T0, half);
        expect(speaking.state.name).toBe("hold");
        expect(speaking.pose).toBe("speak");
        expect(speaking.x).toBe(200);

        const tired = stepWalker(at, agent({ expression: "tired" }), T0, half);
        expect(tired.state.name).toBe("rest");
        expect(tired.pose).toBe("tired");
        expect(tired.marks).toContain("drop");

        const idle = stepWalker(at, agent({ lastActivityAt: 0 }), T0, half);
        expect(idle.state.name).toBe("sleep");
        expect(idle.pose).toBe("sleep");
        expect(idle.marks).toContain("z");
        expect(idle.x).toBe(200);
    });

    it("hangs from the bar wherever it stands, and walks off the terminal when the hang is over", () => {
        // step 20 drops Spider-Man at the ledge's right end, over the terminal, and forces a hang there
        const dropped = walker({ name: "rest", x: 1399, due: T0 + 60_000 });
        const hang = startHang(dropped, agent({ hangs: true }), T0, half);
        const during = stepWalker(hang, agent({ hangs: true }), T0 + HANG_UP_MS + 100, half);
        expect(during.state.restPose).toBe("hang");
        expect(during.hang).toBe("crawl");
        const { step } = drive(
            during.state,
            agent({ hangs: true }),
            T0 + HANG_UP_MS + 100,
            half,
            (s) => s.state.name === "rest" && s.state.restPose !== "hang"
        );
        expect(step.state.name).toBe("rest");
        expect(overlaps(step.x, COVERED)).toBe(false);
    });
});

describe("keepOnFloor", () => {
    const floor = (left: number, right: number) => ({ ...LEDGE, left, right });
    it("stays put while the floor still holds it", () => {
        expect(keepOnFloor(300, floor(100, 600))).toBe(300);
        expect(keepOnFloor(300, floor(100, 590))).toBe(300);
    });
    it("steps inside the floor's end when the floor no longer reaches it", () => {
        expect(keepOnFloor(500, floor(100, 400))).toBe(400 - PET_PX);
        expect(keepOnFloor(50, floor(100, 400))).toBe(100);
    });
});
