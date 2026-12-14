// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { stepView } from "@/app/view/jarvis/jarvistour";
import { describe, expect, it } from "vitest";
import {
    STUDY_TOUR_KEY,
    STUDY_TOUR_STEPS,
    STUDY_TOUR_UI,
    asJarvisStep,
    markStudyTourOffered,
    shouldOfferStudyTour,
    studyTourBack,
    studyTourCount,
    studyTourNext,
} from "./studytour";

const VIEW = { width: 1600, height: 950 };

describe("the steps", () => {
    it("has nine, each with a unique id, a title and a body", () => {
        expect(STUDY_TOUR_STEPS).toHaveLength(9);
        const ids = new Set<string>();
        for (const s of STUDY_TOUR_STEPS) {
            expect(ids.has(s.id)).toBe(false);
            ids.add(s.id);
            expect(s.title.trim()).not.toBe("");
            expect(s.body.trim()).not.toBe("");
        }
    });

    it("follows the spec's order: the four Agent surface steps, Words, Read, Overview, Test, the study agent", () => {
        expect(STUDY_TOUR_STEPS.map((s) => s.id)).toEqual([
            "study:toggle",
            "study:correction",
            "study:say",
            "study:today",
            "study:words",
            "study:read",
            "study:overview",
            "study:test",
            "study:agent",
        ]);
    });

    it("tells the person how often to do each one", () => {
        for (const s of STUDY_TOUR_STEPS) {
            expect(s.body, s.id).toMatch(/\bevery (day|week|month)\b/);
        }
        const often = (id: string) =>
            STUDY_TOUR_STEPS.find((s) => s.id === id)!.body.match(/every (day|week|month)/)?.[1];
        expect(often("study:words")).toBe("day");
        expect(often("study:read")).toBe("day");
        expect(often("study:overview")).toBe("week");
        expect(often("study:test")).toBe("month");
    });

    it("lights the four tabs and New study agent, and names nothing for the four Agent surface steps", () => {
        const targets = Object.fromEntries(STUDY_TOUR_STEPS.map((s) => [s.id, s.target]));
        expect(targets["study:words"]).toEqual(['[data-study-tab-btn="words"]']);
        expect(targets["study:read"]).toEqual(['[data-study-tab-btn="read"]']);
        expect(targets["study:overview"]).toEqual(['[data-study-tab-btn="overview"]']);
        expect(targets["study:test"]).toEqual(['[data-study-tab-btn="test"]']);
        expect(targets["study:agent"]).toEqual(["[data-study-new-agent]"]);
        for (const id of ["study:toggle", "study:correction", "study:say", "study:today"]) {
            expect(targets[id], id).toBeUndefined();
        }
    });

    it("names the Read step by its title and says what to do: read it all, then say what it was about", () => {
        const read = STUDY_TOUR_STEPS.find((s) => s.id === "study:read")!;
        expect(read.title).toBe("Read slowly");
        expect(read.body).toBe(
            "Read one long reply from your agents, all of it, one part at a time. Then say in a sentence or two what it was about. Do it every day."
        );
    });

    it("names the Words review keys: Space, then 1 to 4", () => {
        const words = STUDY_TOUR_STEPS.find((s) => s.id === "study:words")!;
        expect(words.body).toContain("{Space}");
        expect(words.body).toContain("1 to 4");
    });

    it("mentions /study and the New study agent button, and where the tour comes back", () => {
        const agent = STUDY_TOUR_STEPS.find((s) => s.id === "study:agent")!;
        expect(agent.body).toContain("/study");
        expect(agent.body).toContain("New study agent");
        expect(agent.body).toContain("Tips");
    });

    it("keeps to plain words: no Vietnamese, no unfilled key token but {Space}", () => {
        for (const s of STUDY_TOUR_STEPS) {
            expect(`${s.title} ${s.body}`, s.id).toMatch(/^[\x20-\x7e]+$/);
            for (const token of s.body.match(/\{[^{}\s]+\}/g) ?? []) {
                expect(token).toBe("{Space}");
            }
        }
    });

    it("has every button word", () => {
        for (const v of Object.values(STUDY_TOUR_UI)) {
            expect(v.trim()).not.toBe("");
        }
    });
});

describe("the Jarvis tour's box math reads a step", () => {
    it("keeps the target and the one text for both languages", () => {
        const step = STUDY_TOUR_STEPS[4];
        const j = asJarvisStep(step);
        expect(j.id).toBe(step.id);
        expect(j.target).toEqual(step.target);
        expect(j.en).toEqual({ title: step.title, body: step.body });
        expect(j.vi).toEqual(j.en);
    });

    it("lights a step that names a target and centers one that names none", () => {
        const found = [{ left: 100, top: 20, width: 60, height: 28 }];
        expect(stepView(asJarvisStep(STUDY_TOUR_STEPS[4]), found, VIEW).kind).toBe("spot");
        expect(stepView(asJarvisStep(STUDY_TOUR_STEPS[0]), found, VIEW)).toEqual({ kind: "center" });
        expect(stepView(asJarvisStep(STUDY_TOUR_STEPS[4]), [], VIEW)).toEqual({ kind: "center" });
    });
});

describe("stepping", () => {
    it("goes on, and past the last step the tour is over", () => {
        expect(studyTourNext(0, 9)).toBe(1);
        expect(studyTourNext(7, 9)).toBe(8);
        expect(studyTourNext(8, 9)).toBeNull();
    });

    it("goes back, never before the first step", () => {
        expect(studyTourBack(5)).toBe(4);
        expect(studyTourBack(0)).toBe(0);
    });

    it("counts from 1, and a step index past the end shows the last count", () => {
        expect(studyTourCount(0, 9)).toBe("1 / 9");
        expect(studyTourCount(8, 9)).toBe("9 / 9");
        expect(studyTourCount(12, 9)).toBe("9 / 9");
    });
});

describe("the first-open flag", () => {
    const store = (v: string | null) => {
        const m = new Map<string, string>(v == null ? [] : [[STUDY_TOUR_KEY, v]]);
        return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => void m.set(k, x), m };
    };

    it("lives under study.tour.offered", () => {
        expect(STUDY_TOUR_KEY).toBe("study.tour.offered");
    });

    it("shows until it has been shown once", () => {
        expect(shouldOfferStudyTour(store(null))).toBe(true);
        expect(shouldOfferStudyTour(store("true"))).toBe(false);
    });

    it("marking it keeps the tour from showing again", () => {
        const s = store(null);
        markStudyTourOffered(s);
        expect(s.m.get(STUDY_TOUR_KEY)).toBe("true");
        expect(shouldOfferStudyTour(s)).toBe(false);
    });

    it("a storage that throws neither shows the tour nor fails", () => {
        const broken = {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        };
        expect(shouldOfferStudyTour(broken)).toBe(false);
        expect(() => markStudyTourOffered(broken)).not.toThrow();
    });
});
