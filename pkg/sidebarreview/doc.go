// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package sidebarreview is the backend of Review the sidebar: the page that reads every agent in the sidebar and
// suggests which to close and which to keep.
//
// For each agent the page sends (wshrpc.SidebarReviewAgent) it answers one wshrpc.SidebarReviewResult, in this order:
// every agent that needs no model call first, in input order (no transcript yet or its file is gone: empty; kept
// earlier; not Claude: skipped; a cached read for the transcript's size: read), then the reads as they land. An empty
// or skipped answer suggests keep, and the page's rules override it where they decide.
//
//   - A read is one headless haiku call over the last 12 messages of the agent's transcript, with the facts the page
//     knows (title, project, state and its age, whether the last turn ended on a git commit, the unread count). It
//     answers two tagged lines, SUMMARY (at most two short sentences) and SUGGEST (close or keep). An answer with no
//     summary is a failed read; a suggestion other than close reads as keep.
//   - Two worker goroutines each run one call at a time, so at most two reads are in flight. Cancelling the stream
//     cancels its context: queued reads are dropped, calls in flight end, and a read cut short emits nothing. A
//     transcript with no message in it yet (a session that has only made tool calls) is answered empty, with no call.
//   - Reads are cached, and kept marks stored, by the cleaned transcript path, in one file under the wave data dir
//     ({"reads": {path: {size, summary, suggest, at}}, "kept": {path: {size, at}}}), written atomically and pruned of
//     entries untouched for 30 days. A cached read answers while the transcript's size is unchanged; "a new turn" means
//     the transcript grew. A failed read is not cached, so asking again retries it.
//   - A kept agent stays kept while its transcript size is at most the size marked at Keep.
//
// The wshserver handlers (ReviewSidebarCommand, ReviewSidebarKeepCommand) call into this package. The page's own rules
// (reviewmodel.ts) decide close or keep from the roster's state where they can; where one decides, haiku's suggestion
// is not used but its summary still is.
package sidebarreview
