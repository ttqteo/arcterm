// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var _ wshrpc.StudyCommands = (*WshServer)(nil)

// The StudyCommands of English study mode (pkg/study). The interface landed first so the hook, the arc mod and the
// cockpit could be built against it at once; every command answers errNotBuilt until the commands are written.
var errStudyNotBuilt = errors.New("study: not built yet")

func (ws *WshServer) StudyStateCommand(ctx context.Context) (*wshrpc.StudyState, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudySetCommand(ctx context.Context, data wshrpc.CommandStudySetData) (*wshrpc.StudyState, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyPromptCommand(ctx context.Context, data wshrpc.CommandStudyPromptData) (*wshrpc.CommandStudyPromptRtnData, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyHookBeginCommand(ctx context.Context, data wshrpc.CommandStudyHookBeginData) (*wshrpc.CommandStudyHookBeginRtnData, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyHookEndCommand(ctx context.Context, data wshrpc.CommandStudyHookEndData) error {
	return errStudyNotBuilt
}

func (ws *WshServer) StudyNotesCommand(ctx context.Context, data wshrpc.CommandStudyNotesData) (*wshrpc.CommandStudyNotesRtnData, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyNoteAskCommand(ctx context.Context, data wshrpc.CommandStudyNoteAskData) (*wshrpc.StudyNote, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyCountCommand(ctx context.Context, data wshrpc.CommandStudyCountData) error {
	return errStudyNotBuilt
}

func (ws *WshServer) StudyWordsCommand(ctx context.Context) (*wshrpc.CommandStudyWordsRtnData, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyWordAddCommand(ctx context.Context, data wshrpc.CommandStudyWordAddData) (*wshrpc.StudyWordEntry, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyReviewCommand(ctx context.Context, data wshrpc.CommandStudyReviewData) (*wshrpc.StudyWordEntry, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyTodayCommand(ctx context.Context) (*wshrpc.StudyToday, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyTodayCheckCommand(ctx context.Context, data wshrpc.CommandStudyTodayCheckData) (*wshrpc.StudyToday, error) {
	return nil, errStudyNotBuilt
}

func (ws *WshServer) StudyOverviewCommand(ctx context.Context, data wshrpc.CommandStudyOverviewData) (*wshrpc.StudyOverview, error) {
	return nil, errStudyNotBuilt
}
