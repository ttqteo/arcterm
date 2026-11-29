// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import "testing"

func TestJobsHoldPatchWritesTheSetting(t *testing.T) {
	if v, ok := jobsHoldPatch(true).MetaMapType["jobs:hold"]; !ok || v != true {
		t.Fatalf("hold writes jobs:hold true, got %#v", jobsHoldPatch(true).MetaMapType)
	}
	// a release writes false, not a missing key: SetBaseConfigValue merges, so a missing key would keep the hold
	if v, ok := jobsHoldPatch(false).MetaMapType["jobs:hold"]; !ok || v != false {
		t.Fatalf("release writes jobs:hold false, got %#v", jobsHoldPatch(false).MetaMapType)
	}
}
