// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

// The wire of Review the sidebar (pkg/sidebarreview): the page sends the agents it is reviewing, wavesrv answers one
// SidebarReviewResult per agent as it is known, and Close N / Close nothing marks the kept agents by their transcript.

// SidebarReviewAgent is one agent the page asks about: the facts the frontend knows and wavesrv cannot (the roster's
// state and age, the unread count, whether the last turn ended on a git commit). TranscriptPath names its conversation
// and keys the cache and the kept marks; it is empty while the agent has no transcript yet. State is idle, working,
// asking or asleep. AgeMs is how long the agent has been in that state.
type SidebarReviewAgent struct {
	Id             string `json:"id"`
	TranscriptPath string `json:"transcriptpath"`
	Harness        string `json:"harness"`
	Title          string `json:"title"`
	Project        string `json:"project,omitempty"`
	State          string `json:"state"`
	AgeMs          int64  `json:"agems"`
	Committed      bool   `json:"committed,omitempty"`
	Unread         int    `json:"unread,omitempty"`
}

// CommandReviewSidebarData is the agents to review, in the order the page lists them.
type CommandReviewSidebarData struct {
	Agents []SidebarReviewAgent `json:"agents"`
}

// how wavesrv answered for one agent (SidebarReviewResult.Status)
const (
	// SidebarReview_Read: a Claude transcript was read, now or earlier (a cached answer for the same transcript size).
	// Summary and Suggest are set.
	SidebarReview_Read = "read"
	// SidebarReview_Kept: the person kept it at Close N and its transcript has not grown since, so it sits in Kept
	// earlier. Summary is the cached one when there is one for that size, else empty.
	SidebarReview_Kept = "kept"
	// SidebarReview_Skipped: not a Claude agent, so its transcript is never read.
	SidebarReview_Skipped = "skipped"
	// SidebarReview_Empty: no transcript yet, so there is nothing to read. Suggest comes from the rules, else keep.
	SidebarReview_Empty = "empty"
	// SidebarReview_Failed: the read failed or timed out. Error says why; the failure is not cached, so asking again
	// retries it.
	SidebarReview_Failed = "failed"
)

// SidebarReviewResult is the answer for one agent. Suggest is "close" or "keep". It follows the streaming command's
// order: every agent that needs no model call is answered first, in input order, then the reads as they land.
type SidebarReviewResult struct {
	Id      string `json:"id"`
	Status  string `json:"status"` // SidebarReview_*
	Summary string `json:"summary,omitempty"`
	Suggest string `json:"suggest,omitempty"`
	Error   string `json:"error,omitempty"`
}

// CommandReviewSidebarKeepData names the transcripts the person kept; wavesrv stores each one's current size.
type CommandReviewSidebarKeepData struct {
	TranscriptPaths []string `json:"transcriptpaths"`
}
