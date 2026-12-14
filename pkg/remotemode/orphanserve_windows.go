// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

// reapOrphanServes has nothing to do on Windows: the job object ends serve with the Arc that started it.
func reapOrphanServes(int) {}
