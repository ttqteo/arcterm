// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sync"
	"time"
)

// what the phone does to an agent itself, as its row's menu at the desk does
const (
	ManageRename = "rename"
	ManageWake   = "wake"
	ManageSleep  = "sleep"
	ManageClose  = "close"
)

var manageActs = []string{ManageRename, ManageWake, ManageSleep, ManageClose}

// ManageRequest is one of manageActs. Name is the rename's new name ("" takes the given name off), and Force sleeps an
// agent whose background work the person has been told about.
type ManageRequest struct {
	Act   string `json:"-"`
	Name  string `json:"name"`
	Force bool   `json:"force"`
}

// ManageResult is what a sleep has to say: Background lists the running work it would end, and nothing slept; with
// Compacting the agent writes a summary first and sleeps once that lands.
type ManageResult struct {
	Background []string `json:"background,omitempty"`
	Compacting bool     `json:"compacting,omitempty"`
}

// SessionRow is one past conversation. Tab is the agent that has it open now, "" with none; Resumable is whether it
// can be opened as an agent again.
type SessionRow struct {
	Id         string `json:"id"`
	Title      string `json:"title"`
	Project    string `json:"project"`
	LastActive int64  `json:"lastactive"` // unix ms
	Tab        string `json:"tab,omitempty"`
	Resumable  bool   `json:"resumable"`
}

// SessionsPage is one page of past conversations, newest first. Next is the cursor of the page after, "" at the end.
type SessionsPage struct {
	Sessions []SessionRow `json:"sessions"`
	Next     string       `json:"next,omitempty"`
}

// SessionResumeResult is the tab the conversation is open in, and why the text sent with it did not go, "" when it did.
type SessionResumeResult struct {
	Tab    string `json:"tab"`
	Unsent string `json:"unsent,omitempty"`
}

// The hooks below are set by wshserver, as the ones in handover.go are.
var (
	ManageHook func(ctx context.Context, tab string, req ManageRequest) (ManageResult, error)
	// SessionsHook lists past conversations whose title holds query, from cursor on.
	SessionsHook func(ctx context.Context, query, cursor string) (SessionsPage, error)
	// SessionPathHook is the transcript of a past conversation, "" for an id that names none.
	SessionPathHook func(id string) string
	// SessionResumeHook opens a past conversation in a new agent tab, or names the tab that has it open.
	SessionResumeHook func(ctx context.Context, id string) (tab string, err error)
)

// manageTimeout bounds one act: a wake waits up to a minute for the agent to report in.
const manageTimeout = 90 * time.Second

// remoteManage is Deps.Manage. The act outlives the request, as a send does.
func remoteManage(ctx context.Context, tab string, req ManageRequest) (ManageResult, error) {
	if ManageHook == nil {
		return ManageResult{}, errors.New("this computer cannot manage agents")
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), manageTimeout)
	defer cancel()
	// a run's worker is its run's to manage
	if _, _, err := lookupAgent(ctx, tab); err != nil {
		return ManageResult{}, err
	}
	res, err := ManageHook(ctx, tab, req)
	if err != nil {
		return ManageResult{}, fmt.Errorf("%w: %s", ErrWrongState, err)
	}
	return res, nil
}

// sessionIdRe is a Claude Code session id. The id names a file, so nothing else gets past it.
var sessionIdRe = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)

func remoteSessions(ctx context.Context, query, cursor string) (SessionsPage, error) {
	if SessionsHook == nil {
		return SessionsPage{}, errors.New("this computer cannot list conversations")
	}
	return SessionsHook(ctx, query, cursor)
}

func remoteSessionLines(_ context.Context, id string, before int64) (TranscriptChunk, error) {
	if SessionPathHook == nil || TranscriptPageHook == nil {
		return TranscriptChunk{}, errors.New("transcript pages are not available")
	}
	path := ""
	if sessionIdRe.MatchString(id) {
		path = SessionPathHook(id)
	}
	if path == "" {
		return TranscriptChunk{}, &GoneError{Reason: EndExited}
	}
	return TranscriptPageHook(path, before, transcriptPageLines)
}

// resumeMu runs one resume at a time, so a second press waits and finds the tab the first one opened: two processes
// must never write one transcript.
var resumeMu sync.Mutex

// remoteSessionResume opens the conversation as an agent, waits until the phone can open it and hands it text. Once
// the tab exists a failure is told beside it, so the phone opens the agent instead of starting a second one.
func remoteSessionResume(ctx context.Context, id, text string) (SessionResumeResult, error) {
	if SessionResumeHook == nil {
		return SessionResumeResult{}, errors.New("this computer cannot open a conversation")
	}
	if !sessionIdRe.MatchString(id) {
		return SessionResumeResult{}, &GoneError{Reason: EndExited}
	}
	resumeMu.Lock()
	defer resumeMu.Unlock()
	// opened to the end even when the phone locks meanwhile, so the text is not lost with the request
	ctx = context.WithoutCancel(ctx)
	tab, err := SessionResumeHook(ctx, id)
	if err != nil {
		return SessionResumeResult{}, fmt.Errorf("%w: %s", ErrWrongState, err)
	}
	res := SessionResumeResult{Tab: tab}
	if ready := newAgentReady(ctx, tab); !ready.Ready {
		if text != "" {
			res.Unsent = ready.Reason
		}
		return res, nil
	}
	if text == "" {
		return res, nil
	}
	if err := remoteAct(ctx, tab, AgentAction{Kind: ActionSend, Text: text}); err != nil {
		res.Unsent = err.Error()
	}
	return res, nil
}
