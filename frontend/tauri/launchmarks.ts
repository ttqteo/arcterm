// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The whole launch as one `launch:` line in waveapp.log: the shell's marks (src-tauri/src/launchmarks.rs, through
// get_init) and the page's, all in epoch ms, each written as ms from when Windows created the process. Where the shell
// could not read that (not Windows) the line counts from its first mark and says so. A bench reads the line's origin
// beside the time it called spawn: a scan of a new exe can land before the process exists.

/** The shell's marks as get_init carries them (Rust LaunchMarks, serde camelCase). */
export type ShellLaunchMarks = {
    /** When the OS created the shell's process, epoch ms; 0 when it was not read. */
    created: number;
    marks: [string, number][];
};

/** Now, in epoch ms on the clock the shell's marks use. */
export function pageNow(): number {
    return performance.timeOrigin + performance.now();
}

/** Pure: the `launch:` line. Marks are sorted by time and written as ms from the origin, to a tenth. */
export function launchLine(shell: ShellLaunchMarks | undefined, page: [string, number][]): string {
    const marks = [...(shell?.marks ?? []), ...page].sort((a, b) => a[1] - b[1]);
    if (marks.length === 0) {
        return "launch: no marks";
    }
    const fromCreated = (shell?.created ?? 0) > 0;
    const [originName, origin] = fromCreated ? ["created", shell.created] : [marks[0][0], marks[0][1]];
    const parts = marks.map(([name, at]) => `${name}=${(at - origin).toFixed(1)}`);
    return `launch: ms from ${originName} (${origin.toFixed(1)} epoch ms) ${parts.join(" ")}`;
}
