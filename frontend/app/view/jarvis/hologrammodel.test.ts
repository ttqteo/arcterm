// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    ASSEMBLE_DONE_S,
    ASSEMBLE_PARTS,
    assembleReveal,
    DEFAULT_PET_FORM,
    defaultPetForm,
    easeMix,
    HOLOGRAM_BOTTOM_PX,
    HOLOGRAM_FAIL_WINDOW_MS,
    HOLOGRAM_IDLE_FPS,
    HOLOGRAM_LIVE_FPS,
    HOLOGRAM_POLL_MS,
    HOLOGRAM_SIZE_PX,
    HOLOGRAM_VSYNC_SLACK_MS,
    hologramFps,
    hologramPace,
    hologramPose,
    hologramRetry,
    hologramSize,
    hologramWaitMs,
    peekFromTop,
    petForm,
    scrollRoomAboveHologram,
    stepMix,
    toastStackBottom,
} from "./hologrammodel";

const calm = { asking: 0, working: 0, speaking: false, peekOpen: false };

describe("petForm", () => {
    it("keeps the two choices and turns anything else into the hologram, the default", () => {
        expect(DEFAULT_PET_FORM).toBe("hologram");
        expect(petForm("hologram")).toBe("hologram");
        expect(petForm("sprout")).toBe("sprout");
        expect(petForm("orb")).toBe("hologram");
        expect(petForm(undefined)).toBe("hologram");
    });

    it("starts a window whose WebGL draws on the CPU on Sprout", () => {
        expect(defaultPetForm(true)).toBe("sprout");
        expect(defaultPetForm(false)).toBe("hologram");
    });
});

describe("hologramSize", () => {
    it("keeps S, M and L, smallest first, and turns anything else into L", () => {
        expect(hologramSize("s")).toBe("s");
        expect(hologramSize("m")).toBe("m");
        expect(hologramSize("l")).toBe("l");
        expect(hologramSize("xl")).toBe("l");
        expect(hologramSize(undefined)).toBe("l");
        expect(HOLOGRAM_SIZE_PX.s).toBeLessThan(HOLOGRAM_SIZE_PX.m);
        expect(HOLOGRAM_SIZE_PX.m).toBeLessThan(HOLOGRAM_SIZE_PX.l);
        expect(HOLOGRAM_SIZE_PX.l).toBe(132);
    });
});

describe("toastStackBottom", () => {
    it("keeps the stack in the corner while no hologram draws there", () => {
        expect(toastStackBottom(null)).toBe(16);
    });

    it("stands the stack just above the hologram, whatever its size", () => {
        for (const px of Object.values(HOLOGRAM_SIZE_PX)) {
            expect(toastStackBottom(px)).toBeGreaterThan(HOLOGRAM_BOTTOM_PX + px);
        }
        expect(toastStackBottom(HOLOGRAM_SIZE_PX.l)).toBe(180);
    });
});

describe("scrollRoomAboveHologram", () => {
    it("keeps no room while no hologram draws in the corner", () => {
        expect(scrollRoomAboveHologram(null)).toBe(0);
    });

    it("keeps room for the hologram and its gap above the foot, whatever its size", () => {
        expect(scrollRoomAboveHologram(HOLOGRAM_SIZE_PX.s)).toBe(HOLOGRAM_BOTTOM_PX + 80);
        expect(scrollRoomAboveHologram(HOLOGRAM_SIZE_PX.m)).toBe(HOLOGRAM_BOTTOM_PX + 104);
        expect(scrollRoomAboveHologram(HOLOGRAM_SIZE_PX.l)).toBe(HOLOGRAM_BOTTOM_PX + 132);
        for (const px of Object.values(HOLOGRAM_SIZE_PX)) {
            expect(scrollRoomAboveHologram(px)).toBeGreaterThanOrEqual(HOLOGRAM_BOTTOM_PX + px);
        }
    });
});

describe("peekFromTop", () => {
    const corner = { hologram: true, floating: false, inOffice: false, docked: false };

    it("drops the peek from the top while Jarvis is the hologram in the window's corner", () => {
        expect(peekFromTop(corner)).toBe(true);
    });

    it("keeps the peek by Jarvis everywhere else", () => {
        expect(peekFromTop({ ...corner, hologram: false })).toBe(false);
        expect(peekFromTop({ ...corner, floating: true })).toBe(false);
        expect(peekFromTop({ ...corner, inOffice: true })).toBe(false);
        expect(peekFromTop({ ...corner, docked: true })).toBe(false);
    });
});

describe("hologramPose", () => {
    it("is the quiet HUD when nothing runs and nothing waits", () => {
        expect(hologramPose(calm)).toEqual({ asking: 0, busy: false, activity: 0, speaking: false, quiet: true });
    });

    it("raises the asking marker while an agent asks you something", () => {
        expect(hologramPose({ ...calm, asking: 1 })).toMatchObject({ asking: 1, busy: false, quiet: true });
        expect(hologramPose({ ...calm, asking: 4 }).asking).toBe(1);
    });

    it("sets the HUD to work while agents work or Jarvis speaks, without leaving the HUD", () => {
        const working = hologramPose({ ...calm, working: 2 });
        expect(working).toMatchObject({ asking: 0, busy: true, speaking: false, quiet: true });
        expect(working.activity).toBeGreaterThan(0);
        expect(working.activity).toBeLessThan(1);
        expect(hologramPose({ ...calm, speaking: true })).toEqual({
            asking: 0,
            busy: true,
            activity: 0,
            speaking: true,
            quiet: true,
        });
    });

    it("a question and work show together: the marker is up and the form still counts as busy", () => {
        expect(hologramPose({ ...calm, asking: 1, working: 3 })).toMatchObject({ asking: 1, busy: true, quiet: true });
    });

    it("stays faint while agents work or ask, and is solid only while the peek is open", () => {
        expect(hologramPose({ ...calm, peekOpen: true }).quiet).toBe(false);
    });
});

describe("stepMix", () => {
    it("moves toward the target by the elapsed share of the fade", () => {
        expect(stepMix(0, 1, 350, 700)).toBeCloseTo(0.5);
        expect(stepMix(1, 0, 175, 700)).toBeCloseTo(0.75);
    });

    it("never passes the target", () => {
        expect(stepMix(0.9, 1, 700, 700)).toBe(1);
        expect(stepMix(0.1, 0, 700, 700)).toBe(0);
        expect(stepMix(1, 1, 50)).toBe(1);
    });

    it("ignores a negative step and jumps when there is no fade", () => {
        expect(stepMix(0.3, 1, -20, 700)).toBe(0.3);
        expect(stepMix(0, 1, 0, 0)).toBe(1);
    });
});

describe("easeMix", () => {
    it("holds the ends and the middle and clamps outside them", () => {
        expect(easeMix(0)).toBe(0);
        expect(easeMix(1)).toBe(1);
        expect(easeMix(0.5)).toBeCloseTo(0.5);
        expect(easeMix(-1)).toBe(0);
        expect(easeMix(2)).toBe(1);
    });
});

describe("hologramFps", () => {
    it("draws slowly for a settled HUD nobody works in, with the asking marker up or not", () => {
        const pose = hologramPose(calm);
        expect(hologramFps(pose, 0)).toBe(HOLOGRAM_IDLE_FPS);
        expect(hologramFps(pose, 0.4)).toBe(HOLOGRAM_LIVE_FPS);
        expect(hologramFps(hologramPose({ ...calm, working: 1 }), 0)).toBe(HOLOGRAM_LIVE_FPS);
        expect(hologramFps(hologramPose({ ...calm, asking: 1 }), 1)).toBe(HOLOGRAM_IDLE_FPS);
        // the marker coming up
        expect(hologramFps(hologramPose({ ...calm, asking: 1 }), 0)).toBe(HOLOGRAM_LIVE_FPS);
    });
});

describe("hologramPace", () => {
    it("draws at the full rate while it is watched, whatever it shows", () => {
        expect(hologramPace(hologramPose(calm), 0, true)).toBe("full");
        expect(hologramPace(hologramPose({ ...calm, working: 3 }), 0, true)).toBe("full");
    });

    it("unwatched, holds still while nothing works, a question waiting or not, and slows while agents work", () => {
        expect(hologramPace(hologramPose(calm), 0, false)).toBe("frozen");
        expect(hologramPace(hologramPose({ ...calm, working: 2 }), 0, false)).toBe("ambient");
        expect(hologramPace(hologramPose({ ...calm, asking: 1 }), 1, false)).toBe("frozen");
        expect(hologramPace(hologramPose({ ...calm, asking: 1, working: 2 }), 1, false)).toBe("ambient");
    });

    it("unwatched, keeps the full rate for the marker's fade and a bubble", () => {
        // asking began: the marker is still coming up
        expect(hologramPace(hologramPose({ ...calm, asking: 1 }), 0.3, false)).toBe("full");
        expect(hologramPace(hologramPose({ ...calm, speaking: true }), 0, false)).toBe("full");
    });
});

describe("hologramWaitMs", () => {
    it("sleeps the rest of a frame between two draws, less the slack for the refresh it wakes into", () => {
        expect(hologramWaitMs("moving", 20, 0)).toBe(50 - HOLOGRAM_VSYNC_SLACK_MS);
        expect(hologramWaitMs("moving", 20, 30)).toBe(20 - HOLOGRAM_VSYNC_SLACK_MS);
        // a draw already due asks for the next frame at once
        expect(hologramWaitMs("moving", 20, 50)).toBe(0);
        expect(hologramWaitMs("moving", 20, 400)).toBe(0);
    });

    it("looks again at the poll while nothing can draw", () => {
        expect(hologramWaitMs("off", 0, 0)).toBe(HOLOGRAM_POLL_MS);
        expect(hologramWaitMs("still", 0, 0)).toBe(HOLOGRAM_POLL_MS);
    });
});

describe("assembleReveal", () => {
    it("shows nothing at the start and every part in place once the HUD is whole", () => {
        for (let part = 0; part < ASSEMBLE_PARTS; part++) {
            expect(assembleReveal(0, part)).toBe(0);
            expect(assembleReveal(ASSEMBLE_DONE_S, part)).toBe(1);
            expect(assembleReveal(60, part)).toBe(1);
        }
    });

    it("lights the core first, then the rings from the inside out", () => {
        const t = 0.5;
        const reveals = Array.from({ length: ASSEMBLE_PARTS }, (_, part) => assembleReveal(t, part));
        for (let part = 1; part < ASSEMBLE_PARTS; part++) {
            expect(reveals[part]).toBeLessThanOrEqual(reveals[part - 1]);
        }
        expect(reveals[0]).toBeGreaterThan(0);
        expect(reveals[ASSEMBLE_PARTS - 1]).toBe(0);
    });

    it("eases out: past half its time a part is more than half in", () => {
        const half = assembleReveal(0.1 + 0.25, 0);
        expect(half).toBeGreaterThan(0.5);
        expect(half).toBeLessThan(1);
    });

    it("reads a clock that is not a number as not started", () => {
        expect(assembleReveal(Number.NaN, 0)).toBe(0);
    });
});

describe("hologramRetry", () => {
    it("tries the hologram again after a first and a second loss", () => {
        const one = hologramRetry([], 1_000);
        expect(one).toEqual({ fails: [1_000], retry: true });
        const two = hologramRetry(one.fails, 10_000);
        expect(two).toEqual({ fails: [1_000, 10_000], retry: true });
    });
    it("stops on the third loss inside the window, so a failing GPU cannot loop", () => {
        expect(hologramRetry([1_000, 10_000], 20_000)).toEqual({ fails: [1_000, 10_000, 20_000], retry: false });
    });
    it("forgets losses older than the window, so a loss now and then always comes back", () => {
        const now = 5_000 + HOLOGRAM_FAIL_WINDOW_MS;
        expect(hologramRetry([1_000, 5_000], now)).toEqual({ fails: [now], retry: true });
    });
});
