// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
)

const (
	remoteTestOpen   = "11111111-0000-4000-8000-000000000001"
	remoteTestClosed = "11111111-0000-4000-8000-000000000002"
)

// remoteTestSessions scripts the scan and a roster whose one agent has remoteTestOpen open.
func remoteTestSessions(t *testing.T, sessions ...agentsessions.SessionInfo) *[]agentsessions.PageOpts {
	t.Helper()
	tf := agentFacts(agentsTabA, "lead", agentsBlockA, "claude", baseds.AgentState_Idle)
	tf.HasStream = true
	tf.Status.TranscriptPath = "/t/" + remoteTestOpen + ".jsonl"
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{tf}})
	var asked []agentsessions.PageOpts
	prev := remoteScanSessions
	remoteScanSessions = func(o agentsessions.PageOpts) (agentsessions.Page, error) {
		asked = append(asked, o)
		return agentsessions.Page{Sessions: sessions, Next: "n1"}, nil
	}
	t.Cleanup(func() { remoteScanSessions = prev })
	return &asked
}

func TestRemoteSessions(t *testing.T) {
	asked := remoteTestSessions(t,
		agentsessions.SessionInfo{ID: remoteTestOpen, Runtime: "claude", Task: "Fix the push notes\nmore", ProjectName: "arc", LastActiveTs: 9, ResumeCommand: "claude --resume x"},
		agentsessions.SessionInfo{ID: remoteTestClosed, Runtime: "claude", Task: "Read only", ProjectName: "arc", LastActiveTs: 5},
	)
	page, err := RemoteSessions(context.Background(), "push", "c0")
	if err != nil {
		t.Fatal(err)
	}
	if o := (*asked)[0]; o.Query != "push" || o.Cursor != "c0" || o.Runtime != "claude" || o.Limit != remoteSessionsPage {
		t.Errorf("scanned with %+v", o)
	}
	if len(page.Sessions) != 2 || page.Next != "n1" {
		t.Fatalf("page = %+v", page)
	}
	open, closed := page.Sessions[0], page.Sessions[1]
	if open.Tab != agentsTabA || !open.Resumable || open.Title != "Fix the push notes" || open.LastActive != 9 || open.Project != "arc" {
		t.Errorf("open conversation = %+v, want it in the tab that has it", open)
	}
	if closed.Tab != "" || closed.Resumable {
		t.Errorf("closed conversation = %+v, want no tab and not resumable", closed)
	}
}

// a conversation an agent has open is never started a second time: two processes would write one transcript
func TestRemoteSessionResume(t *testing.T) {
	gone := filepath.Join(t.TempDir(), "gone")
	remoteTestSessions(t, agentsessions.SessionInfo{ID: remoteTestClosed, Runtime: "claude", ProjectPath: gone, ResumeCommand: "claude --resume x"})
	prev := jarvis.SpawnPlainAgent
	t.Cleanup(func() { jarvis.SpawnPlainAgent = prev })
	jarvis.SpawnPlainAgent = func(context.Context, jarvis.PlainAgentSpec) (string, string, error) {
		t.Error("an agent was started")
		return "", "", nil
	}
	if tab, err := RemoteSessionResume(context.Background(), remoteTestOpen); err != nil || tab != agentsTabA {
		t.Errorf("resume of an open conversation = %q, %v, want its tab", tab, err)
	}
	if _, err := RemoteSessionResume(context.Background(), remoteTestClosed); err == nil || !strings.Contains(err.Error(), "its folder is gone") {
		t.Errorf("resume with no folder = %v", err)
	}
}
