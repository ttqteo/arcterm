// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useProjectLabel } from "./projectsstore";

// A project key as the text a view shows: its label (projects.json `label`), else the key. A view that needs the name in
// a string (a title, a placeholder) calls useProjectLabel itself.
export function ProjectName({ project }: { project: string }) {
    return <>{useProjectLabel(project)}</>;
}
