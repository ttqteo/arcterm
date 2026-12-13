// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2): one long reply of the
// person's own agents a day, read one part at a time on the Study surface's Read tab, then a one- or two-sentence summary
// that haiku checks for the main idea. This file holds the day's text, its pick, its parts and its check; the cockpit asks
// for them through StudyReadCommand and StudyReadCheckCommand.
//
// Task 4 of the plan landed only the shape both commands answer with: the day, and nothing to read. The capture at
// StudyHookBegin, the pick, the blocks and the check are filled in by the wavesrv task that follows.

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Read is the day's slow read: the day with its parts, or just the day while it has nothing to read yet.
func (s *Service) Read(ctx context.Context) (wshrpc.StudyRead, error) {
	return wshrpc.StudyRead{Date: s.now().Format(dateLayout)}, nil
}

// ReadCheck checks the summary the person wrote after the last part of the read of d.Date.
func (s *Service) ReadCheck(ctx context.Context, d wshrpc.CommandStudyReadCheckData) (wshrpc.StudyRead, error) {
	return wshrpc.StudyRead{}, errors.New("study: the slow read is not built yet")
}
