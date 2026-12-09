// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The English hours (spec 2026-12-09-study-tips-design.md, decisions 14 to 17): the schedule that turns English only on and
// off by itself. These are the three seams the Service calls it through; until the schedule is built they keep what the
// toggle did before it.

// setEnglish is a manual turn of the toggle (StudySet). It is the one place the schedule's rules for a turn-off inside the
// hours will live.
func (s *Service) setEnglish(on bool) error {
	return s.vault.SetEnglish(on)
}

// scheduleView adds the schedule's fields (Hours, Until, OffToday) to the state view.
func (s *Service) scheduleView(v *wshrpc.StudyState) {}

// StartSchedule starts the loop that applies the newest start or end of the hours to the toggle. It returns at once.
func (s *Service) StartSchedule(ctx context.Context) {}
