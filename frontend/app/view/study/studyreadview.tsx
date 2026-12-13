// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Read tab (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2): one long
// reply of the person's agents, read one part at a time. A stub for now: the tab's place, its header line and one muted
// line; the text, the keys, Listen and the check come with the Read tab's own task.

export const READ_LINE = "One long reply a day, read to the end";

export function StudyReadView() {
    return (
        <div data-study-read-stub className="text-[12.5px] text-muted">
            The slow read is coming.
        </div>
    );
}
