// frontend/app/view/agents/loglayout.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what the Diff panel's Log tab gives way on in a panel narrower than the default it was laid out for. At the
// 280px minimum the author and path chips left the filter field "/ Filt", and a row's ref chips left its subject one
// character. Under the default the two things the person reads keep their room on purpose: the filter field takes a
// line of its own with the chips under it, and a row drops its author mark (the row's title and the commit's details
// both name the author) while its ref chip shrinks, truncated, so the subject keeps SUBJECT_MIN_PX. From the default
// up nothing changes.

import { PANEL_WIDTH_DEFAULT } from "./difflayout";

export const LOG_ROOM_PX = PANEL_WIDTH_DEFAULT;

// About ten characters of a subject at the row's 11.5px.
export const SUBJECT_MIN_PX = 64;

export type LogLayout = {
    // the filter field on a line of its own, the chips wrapping under it
    filterWraps: boolean;
    // the author's initials at a row's end
    showsInitials: boolean;
    // the subject's floor, which the ref chip shrinks to keep; null leaves the row as it is drawn at the default
    subjectMinPx: number | null;
};

export function logLayout(panelWidth: number): LogLayout {
    const narrow = panelWidth < LOG_ROOM_PX;
    return {
        filterWraps: narrow,
        showsInitials: !narrow,
        subjectMinPx: narrow ? SUBJECT_MIN_PX : null,
    };
}
