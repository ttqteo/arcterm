// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"log"
	"path/filepath"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/memroots"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var _ wshrpc.StudyCommands = (*WshServer)(nil)

// The StudyCommands of English study mode: thin glue over pkg/study's Service, the one owner of the study facts. The
// Service is one per wavesrv; its vault half is `<vault>/study` (syncs between machines) and its machine half is
// `<wave data dir>/study`. A failure is logged with the "[study]" prefix and returned to the caller, and a panic is
// recovered into an error, so none reaches the RPC layer.
var studyService = sync.OnceValue(func() *study.Service {
	return study.New(study.Config{
		VaultDir:   filepath.Join(memroots.VaultRoot(), "study"),
		MachineDir: filepath.Join(wavebase.GetWaveDataDir(), "study"),
		NotesDir:   func() string { return wconfig.GetWatcher().GetFullConfig().Settings.StudyNotesDir },
		Hours:      func() string { return wconfig.GetWatcher().GetFullConfig().Settings.StudyHours },
		BlockDir:   studyBlockDir,
		Run:        study.RunHeadless,
		Publish:    publishStudyChanged,
	})
})

// studyBlockDir is the working folder of a block's agent: the newest one its hooks reported, else the folder it was
// started in. "" when neither is known.
func studyBlockDir(blockId string) string {
	if cwd := orchestrate.LatestAgentStatus(blockId, "").Cwd; cwd != "" {
		return cwd
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return ""
	}
	return block.Meta.GetString(waveobj.MetaKey_CmdCwd, "")
}

// StartStudySchedule starts the English hours loop (pkg/study Service.StartSchedule): every minute the newest start or end
// of the hours in the machine setting study:hours is applied to the shared English only toggle, so the toggle changes on
// time with Chat closed. It writes the vault, so a snapshot store leaves it off (cmd/server snapshotSkips).
func StartStudySchedule(ctx context.Context) {
	studyService().StartSchedule(ctx)
}

// publishStudyChanged is the event study:changed, to everyone who subscribed to it.
func publishStudyChanged(d wshrpc.StudyChangedData) {
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_StudyChanged, Data: d})
}

// studyDo runs one command of the Service: a failure is logged and returned, and a panic becomes an error.
func studyDo[T any](op string, f func() (T, error)) (out T, err error) {
	defer func() {
		if perr := panichandler.PanicHandler("study:"+op, recover()); perr != nil {
			err = perr
		}
	}()
	out, err = f()
	if err != nil {
		log.Printf("[study] %s: %v", op, err)
	}
	return out, err
}

func (ws *WshServer) StudyStateCommand(ctx context.Context) (*wshrpc.StudyState, error) {
	st, err := studyDo("StudyState", func() (wshrpc.StudyState, error) { return studyService().State(ctx) })
	if err != nil {
		return nil, err
	}
	return &st, nil
}

func (ws *WshServer) StudySetCommand(ctx context.Context, data wshrpc.CommandStudySetData) (*wshrpc.StudyState, error) {
	st, err := studyDo("StudySet", func() (wshrpc.StudyState, error) { return studyService().Set(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &st, nil
}

func (ws *WshServer) StudyPromptCommand(ctx context.Context, data wshrpc.CommandStudyPromptData) (*wshrpc.CommandStudyPromptRtnData, error) {
	line, err := studyDo("StudyPrompt", func() (string, error) { return studyService().Prompt(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandStudyPromptRtnData{Context: line}, nil
}

func (ws *WshServer) StudyHookBeginCommand(ctx context.Context, data wshrpc.CommandStudyHookBeginData) (*wshrpc.CommandStudyHookBeginRtnData, error) {
	call, err := studyDo("StudyHookBegin", func() (wshrpc.CommandStudyHookBeginRtnData, error) {
		return studyService().HookBegin(ctx, data)
	})
	if err != nil {
		return nil, err
	}
	return &call, nil
}

func (ws *WshServer) StudyHookEndCommand(ctx context.Context, data wshrpc.CommandStudyHookEndData) error {
	_, err := studyDo("StudyHookEnd", func() (struct{}, error) { return struct{}{}, studyService().HookEnd(ctx, data) })
	return err
}

func (ws *WshServer) StudyNotesCommand(ctx context.Context, data wshrpc.CommandStudyNotesData) (*wshrpc.CommandStudyNotesRtnData, error) {
	notes, err := studyDo("StudyNotes", func() ([]wshrpc.StudyNote, error) { return studyService().Notes(data.Session), nil })
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandStudyNotesRtnData{Notes: notes}, nil
}

func (ws *WshServer) StudyNoteAskCommand(ctx context.Context, data wshrpc.CommandStudyNoteAskData) (*wshrpc.StudyNote, error) {
	note, err := studyDo("StudyNoteAsk", func() (wshrpc.StudyNote, error) { return studyService().NoteAsk(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &note, nil
}

func (ws *WshServer) StudyCountCommand(ctx context.Context, data wshrpc.CommandStudyCountData) error {
	_, err := studyDo("StudyCount", func() (struct{}, error) { return struct{}{}, studyService().Count(ctx, data) })
	return err
}

func (ws *WshServer) StudyWordsCommand(ctx context.Context) (*wshrpc.CommandStudyWordsRtnData, error) {
	words, err := studyDo("StudyWords", func() (wshrpc.CommandStudyWordsRtnData, error) { return studyService().Words(), nil })
	if err != nil {
		return nil, err
	}
	return &words, nil
}

func (ws *WshServer) StudyWordAddCommand(ctx context.Context, data wshrpc.CommandStudyWordAddData) (*wshrpc.StudyWordEntry, error) {
	entry, err := studyDo("StudyWordAdd", func() (wshrpc.StudyWordEntry, error) { return studyService().WordAdd(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &entry, nil
}

func (ws *WshServer) StudyReviewCommand(ctx context.Context, data wshrpc.CommandStudyReviewData) (*wshrpc.StudyWordEntry, error) {
	entry, err := studyDo("StudyReview", func() (wshrpc.StudyWordEntry, error) { return studyService().Review(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &entry, nil
}

func (ws *WshServer) StudyTodayCommand(ctx context.Context) (*wshrpc.StudyToday, error) {
	today, err := studyDo("StudyToday", func() (wshrpc.StudyToday, error) { return studyService().Today(ctx) })
	if err != nil {
		return nil, err
	}
	return &today, nil
}

func (ws *WshServer) StudyTodayCheckCommand(ctx context.Context, data wshrpc.CommandStudyTodayCheckData) (*wshrpc.StudyToday, error) {
	today, err := studyDo("StudyTodayCheck", func() (wshrpc.StudyToday, error) { return studyService().TodayCheck(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &today, nil
}

func (ws *WshServer) StudyOverviewCommand(ctx context.Context, data wshrpc.CommandStudyOverviewData) (*wshrpc.StudyOverview, error) {
	ov, err := studyDo("StudyOverview", func() (wshrpc.StudyOverview, error) { return studyService().Overview(ctx, data), nil })
	if err != nil {
		return nil, err
	}
	return &ov, nil
}

func (ws *WshServer) StudyUseItCommand(ctx context.Context, data wshrpc.CommandStudyUseItData) (*wshrpc.CommandStudyUseItRtnData, error) {
	rtn, err := studyDo("StudyUseIt", func() (wshrpc.CommandStudyUseItRtnData, error) { return studyService().UseIt(ctx, data) })
	if err != nil {
		return nil, err
	}
	return &rtn, nil
}
