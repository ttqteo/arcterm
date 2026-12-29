// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const manageTestSession = "0ccf9231-2de2-4ec7-a8d3-6886a6a08b69"

func TestRemoteManage(t *testing.T) {
	worker := handTestClaude("tab-w")
	worker.RunWorker = true
	handTestEnv(t, handTestClaude("tab-a"), agentsTestAsleep("tab-s"), worker)
	prev := ManageHook
	t.Cleanup(func() { ManageHook = prev })
	var got []string
	var hookErr error
	ManageHook = func(ctx context.Context, tab string, req ManageRequest) (ManageResult, error) {
		if ctx.Err() != nil {
			t.Error("the act was cut off with the request that asked for it")
		}
		got = append(got, tab+" "+req.Act)
		return ManageResult{Compacting: true}, hookErr
	}
	left, cancel := context.WithCancel(context.Background())
	cancel()
	if res, err := remoteManage(left, "tab-a", ManageRequest{Act: ManageSleep}); err != nil || !res.Compacting {
		t.Errorf("sleep = %+v, %v", res, err)
	}
	if _, err := remoteManage(context.Background(), "tab-s", ManageRequest{Act: ManageWake}); err != nil {
		t.Errorf("wake of a sleeping agent: %v", err)
	}
	if _, err := remoteManage(context.Background(), "tab-w", ManageRequest{Act: ManageClose}); !errors.Is(err, ErrWrongState) {
		t.Errorf("close of a run's worker = %v, want ErrWrongState", err)
	}
	var gone *GoneError
	if _, err := remoteManage(context.Background(), "tab-none", ManageRequest{Act: ManageClose}); !errors.As(err, &gone) {
		t.Errorf("close of a tab with no agent = %v, want a *GoneError", err)
	}
	if !slices.Equal(got, []string{"tab-a sleep", "tab-s wake"}) {
		t.Errorf("the desk was asked %v", got)
	}
	hookErr = errors.New("it is in the middle of a turn")
	if _, err := remoteManage(context.Background(), "tab-a", ManageRequest{Act: ManageSleep}); !errors.Is(err, ErrWrongState) || !strings.Contains(err.Error(), hookErr.Error()) {
		t.Errorf("a refusal = %v, want ErrWrongState with the desk's reason", err)
	}
}

func TestRemoteSessionLinesTakesOnlySessionIds(t *testing.T) {
	prev := SessionPathHook
	t.Cleanup(func() { SessionPathHook = prev })
	var asked []string
	SessionPathHook = func(id string) string {
		asked = append(asked, id)
		return "/t/" + id + ".jsonl"
	}
	calls := transcriptPageTestHook(t, TranscriptChunk{Cursor: 3}, nil)
	if got, err := remoteSessionLines(context.Background(), manageTestSession, -1); err != nil || got.Cursor != 3 {
		t.Fatalf("lines = %+v, %v", got, err)
	}
	for _, id := range []string{"", "../../etc/passwd", manageTestSession + "/..", "*"} {
		var gone *GoneError
		if _, err := remoteSessionLines(context.Background(), id, -1); !errors.As(err, &gone) {
			t.Errorf("id %q = %v, want a *GoneError", id, err)
		}
	}
	if len(asked) != 1 || len(*calls) != 1 {
		t.Errorf("a bad id reached the disk: %v, %v", asked, *calls)
	}
}

// manageTestResume scripts SessionResumeHook and shortens the wait for the tab to open.
func manageTestResume(t *testing.T, hook func(context.Context, string) (string, error)) {
	t.Helper()
	prevHook, prevWait, prevPoll := SessionResumeHook, newAgentWait, newAgentPoll
	SessionResumeHook, newAgentWait, newAgentPoll = hook, 100*time.Millisecond, 5*time.Millisecond
	t.Cleanup(func() { SessionResumeHook, newAgentWait, newAgentPoll = prevHook, prevWait, prevPoll })
}

func TestRemoteSessionResume(t *testing.T) {
	_, roster := handTestEnv(t)
	sent := agentsTestSendHook(t, nil)
	manageTestResume(t, func(_ context.Context, id string) (string, error) {
		time.AfterFunc(20*time.Millisecond, func() { roster.set(handTestClaude("t-back")) })
		return "t-back", nil
	})
	got, err := remoteSessionResume(context.Background(), manageTestSession, "go on")
	if err != nil || got != (SessionResumeResult{Tab: "t-back"}) {
		t.Fatalf("resume = %+v, %v", got, err)
	}
	if !slices.Equal(*sent, []string{"t-back: go on"}) {
		t.Errorf("sent %q, want the text once the tab opened", *sent)
	}
	var gone *GoneError
	if _, err := remoteSessionResume(context.Background(), "../x", "go"); !errors.As(err, &gone) {
		t.Errorf("a bad id = %v, want a *GoneError", err)
	}
}

// Once the tab exists a failure is told beside it: a second press would start a second agent.
func TestRemoteSessionResumeNamesTheTabWithUnsentText(t *testing.T) {
	handTestEnv(t)
	sent := agentsTestSendHook(t, nil)
	manageTestResume(t, func(context.Context, string) (string, error) { return "t-slow", nil })
	got, err := remoteSessionResume(context.Background(), manageTestSession, "go on")
	if err != nil || got.Tab != "t-slow" || got.Unsent == "" || len(*sent) != 0 {
		t.Errorf("resume = %+v, %v, sent %q; want the tab and why the text did not go", got, err, *sent)
	}
	if got, _ := remoteSessionResume(context.Background(), manageTestSession, ""); got.Unsent != "" {
		t.Errorf("with no text nothing is unsent, got %+v", got)
	}
}

// two presses open one agent at a time, so the second finds the tab the first one made
func TestRemoteSessionResumeRunsOneAtATime(t *testing.T) {
	handTestEnv(t, handTestClaude("t-back"))
	var mu sync.Mutex
	in, most := 0, 0
	manageTestResume(t, func(context.Context, string) (string, error) {
		mu.Lock()
		in++
		most = max(most, in)
		mu.Unlock()
		time.Sleep(20 * time.Millisecond)
		mu.Lock()
		in--
		mu.Unlock()
		return "t-back", nil
	})
	var wg sync.WaitGroup
	for range 3 {
		wg.Go(func() { remoteSessionResume(context.Background(), manageTestSession, "") })
	}
	wg.Wait()
	if most != 1 {
		t.Errorf("%d resumes ran at once, want 1", most)
	}
}
