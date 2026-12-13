// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's first-time tour (spec 2026-12-10-study-five-features-design.md, decision 6 and "Tour"; the Read step
// is spec 2026-12-13-study-listen-slow-read-design.md's): the nine steps, in
// one text of plain English (Easy level, which every level reads), and the first-open flag. Pure, so studytourview.tsx only
// measures and draws. The box math is the Jarvis tour's (jarvistour.ts stepView, mergeBoxes), and the lit controls are found
// by jarvistouractions.ts targetRects; both read a Jarvis `TourStep`, which holds a text in two languages, so a step here is
// handed to them through `asJarvisStep`, with its one text standing in for both.
//
// A body may name a key as `{Space}`: the view fills it for the platform (keysym.fillKeys), as the Jarvis tour's does.

import type { TourStep } from "@/app/view/jarvis/jarvistour";

export interface StudyTourStep {
    id: string;
    title: string;
    body: string;
    /** Alternatives, tried in order: the first that matches is lit. A step with none names no place on this surface, and its
     *  card shows in the middle. */
    target?: string[];
}

// The first four steps are about the Agent surface (the toggle and the corrections live in Chat, Today in the rail), which
// this surface has no controls for, so their cards show in the middle, as the Jarvis tour's do for a place it cannot light.
export const STUDY_TOUR_STEPS: readonly StudyTourStep[] = [
    {
        id: "study:toggle",
        title: "Turn on English only",
        body: "Under the chat box, find the English only switch. Turn it on. Then every agent writes to you in English, at your level. Leave it on every day.",
    },
    {
        id: "study:correction",
        title: "Read your corrections",
        body: "When you write to an agent, a small box under your message shows what to fix. Read it after each message. It takes a few seconds, every day.",
    },
    {
        id: "study:say",
        title: "Use the Say line",
        body: "Do not know a word in English? Write it in Vietnamese, inside your English sentence. The box under your message has a Say line that shows how to say it in English. Use it every day.",
    },
    {
        id: "study:today",
        title: "Do Today",
        body: "Next to the chat, open the Study tab, then Today. It gives you three small steps and 10 new words. Do it every day.",
    },
    {
        id: "study:words",
        title: "Review your words",
        body: "Words keeps the new words you meet. Open it and review the words that are due. Press {Space} to see the answer. Then press 1 to 4 to say how easy it was. Do this every day.",
        target: ['[data-study-tab-btn="words"]'],
    },
    {
        id: "study:read",
        title: "Read slowly",
        body: "Read one long reply from your agents, all of it, one part at a time. Then say in a sentence or two what it was about. Do it every day.",
        target: ['[data-study-tab-btn="read"]'],
    },
    {
        id: "study:overview",
        title: "See how you are doing",
        body: "Overview shows how your English is going. Every Monday it adds a recap: your level for the week, your top mistakes and 10 words to review. Read it every week.",
        target: ['[data-study-tab-btn="overview"]'],
    },
    {
        id: "study:test",
        title: "Take the monthly test",
        body: "The Test checks your writing, reading and listening. It takes about 25 minutes. It gives you a rough level, not an official one. Take it every month.",
        target: ['[data-study-tab-btn="test"]'],
    },
    {
        id: "study:agent",
        title: "Practice with a tutor",
        body: "Press New study agent to chat with an English tutor. It always writes in English. You can also type /study and paste a text in any chat: the agent explains the hard words, then asks you 3 questions. Do it every week. To see this tour again, open Tips.",
        target: ["[data-study-new-agent]"],
    },
];

/** The words on the card's buttons and count. */
export const STUDY_TOUR_UI = { next: "Next", back: "Back", done: "Done", close: "Close" } as const;

/** The step as the Jarvis tour's box math and `targetRects` read it: the one text stands in for both languages. */
export function asJarvisStep(step: StudyTourStep): TourStep {
    const text = { title: step.title, body: step.body };
    return { id: step.id, target: step.target, vi: text, en: text };
}

/** The step to show after `index`, or null past the last: the tour is over. */
export function studyTourNext(index: number, total: number): number | null {
    return index + 1 >= total ? null : index + 1;
}

/** The step before `index`, never before the first. */
export function studyTourBack(index: number): number {
    return Math.max(0, index - 1);
}

/** The count the card shows: `3 / 9`. */
export function studyTourCount(index: number, total: number): string {
    return `${Math.min(index, total - 1) + 1} / ${total}`;
}

// The first-open flag. Read when the Study surface mounts rather than held in an atomWithStorage, whose value is read once at
// module load: the CDP harness sets it after load (scripts/cdp/verify.mjs), so no other scenario sees the tour.
export const STUDY_TOUR_KEY = "study.tour.offered";

interface FlagStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** Whether the tour shows itself: not once it has been shown, and not when storage cannot be read. */
export function shouldOfferStudyTour(storage: FlagStorage): boolean {
    try {
        return storage.getItem(STUDY_TOUR_KEY) !== "true";
    } catch {
        return false;
    }
}

export function markStudyTourOffered(storage: FlagStorage): void {
    try {
        storage.setItem(STUDY_TOUR_KEY, "true");
    } catch {
        // a blocked storage shows the tour again next launch; nothing else depends on it
    }
}
