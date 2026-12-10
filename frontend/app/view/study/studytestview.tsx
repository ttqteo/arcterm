// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Test tab: the monthly level check (spec 2026-12-10-study-five-features-design.md, decision 4).
// A stub until the test is built; the tab, its address (study:test) and the rail's dot are wired already.

/** The line under the title on the Test tab. */
export const TEST_LINE = "A rough level check, once a month";

export function StudyTestView() {
    return (
        <div data-study-test className="text-[13px] text-muted">
            The monthly test is coming.
        </div>
    );
}
