// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Entry of the phone page's reading of git's output (pkg/remotemode/web/static/gitview.js, built by
// scripts/sync-remote-web.mjs): the desk's own parsers of a change list and of a patch.

export { parseGitChanges } from "./gitstatus";
export { parseUnifiedDiff } from "./unifieddiff";
