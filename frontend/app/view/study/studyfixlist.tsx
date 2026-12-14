// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Fix list of a check's result: the wrong span struck through, the right one, the reason. Today's practice answer
// (studytodayview.tsx) and the slow read's summary (studyreadview.tsx) draw it the same way.

/** The fixes of a checked answer; "Nothing to fix." when there are none. */
export function StudyFixList({ fixes }: { fixes: StudyFix[] }) {
    if (fixes.length === 0) {
        return (
            <div data-study-nofix className="text-secondary">
                Nothing to fix.
            </div>
        );
    }
    return (
        <div data-study-fixes className="flex flex-col gap-[2px]">
            <span className="text-[11px] text-muted">Fix</span>
            {fixes.map((f, i) => (
                <div key={`${f.wrong}>${f.right}:${i}`} data-study-fix className="break-words">
                    <span data-study-wrong className="text-error line-through">
                        {f.wrong}
                    </span>{" "}
                    <span aria-hidden className="text-muted">
                        →
                    </span>{" "}
                    <span data-study-right className="text-success">
                        {f.right}
                    </span>
                    {f.why ? (
                        <span data-study-why className="text-secondary">
                            {" "}
                            · {f.why}
                        </span>
                    ) : null}
                </div>
            ))}
        </div>
    );
}
