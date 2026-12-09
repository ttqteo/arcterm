// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package study is arcterm's English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the
// toggle, the level, each message's correction note, the notebook of words, the daily counters and the Monday recap.
// wavesrv owns every one of those facts; the agent hook, the arc mod and the cockpit only ask it through the
// StudyCommands RPCs (pkg/wshrpc/wshrpctypes_study.go).
package study

import "github.com/wavetermdev/waveterm/pkg/chatsuggest"

// Key names one message: the same key Chat's suggested replies use for a reply, so the mod's answer and Chat's ask of
// one message meet. The cockpit's twin is studyKey in frontend/app/view/study/studykey.ts; both pin the same vectors.
func Key(text string) string {
	return chatsuggest.ReplyKey(text)
}
