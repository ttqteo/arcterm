// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import "github.com/wavetermdev/waveterm/pkg/wshrpc"

// The words of the day (spec 2026-12-09-study-tips-design.md, decisions 18 to 20): ten new words a day, chosen from the
// notebook's New words and the word lists (decks.go). These are the two seams the Service calls it through; until the
// list is built a day has none, which leaves every New word due as it was.

// ensureDaily makes today's list when this is the first read of the day to need it. It runs before a read of the state,
// the notebook or the Overview.
func (s *Service) ensureDaily() {}

// dailyView adds today's list (Daily) to the state view and takes the New words that are not in it out of Due.
func (s *Service) dailyView(v *wshrpc.StudyState) {}
