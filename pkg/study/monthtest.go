// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The monthly test (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 4): writing, reading and
// listening, once a month, graded to a rough CEFR level. These are the interface the cockpit builds on; the test itself
// is built in a later task, and until then each step answers an error.

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var errTestNotBuilt = errors.New("study: the monthly test is not built yet")

// Test is this month's test as the cockpit may see it (no right answers, no listening text before submit).
func (s *Service) Test(ctx context.Context) (wshrpc.StudyTest, error) {
	return wshrpc.StudyTest{}, errTestNotBuilt
}

// TestStart starts this month's test, or answers the one in progress.
func (s *Service) TestStart(ctx context.Context) (wshrpc.StudyTest, error) {
	return wshrpc.StudyTest{}, errTestNotBuilt
}

// TestSave keeps the answers so far of the test in progress.
func (s *Service) TestSave(ctx context.Context, d wshrpc.CommandStudyTestSaveData) (wshrpc.StudyTest, error) {
	return wshrpc.StudyTest{}, errTestNotBuilt
}

// TestSubmit hands in the test in progress to be graded.
func (s *Service) TestSubmit(ctx context.Context, d wshrpc.CommandStudyTestSaveData) (wshrpc.StudyTest, error) {
	return wshrpc.StudyTest{}, errTestNotBuilt
}
