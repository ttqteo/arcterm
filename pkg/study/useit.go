// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// UseIt is the sentence a person writes at a Words review card with the word they just graded (spec
// 2026-12-09-study-tips-design.md, decision 13): one headless call corrects it, and a right use of the word is tagged
// "you wrote it". It is the StudyUseIt command's one owner; until it is built it answers an error and calls nothing.
func (s *Service) UseIt(ctx context.Context, d wshrpc.CommandStudyUseItData) (wshrpc.CommandStudyUseItRtnData, error) {
	return wshrpc.CommandStudyUseItRtnData{}, errors.New("study: use it is not built yet")
}
