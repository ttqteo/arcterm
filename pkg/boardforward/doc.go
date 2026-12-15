// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package boardforward is the line between a board and its agent: the two markers that head a message typed into the
// agent as the user's own, which Chat recognizes (it draws the chip) and the reply search finds by their turn id.
//
//   - Marker heads a board question forwarded to the agent: `[From board "<board>" · on <labels> · turn <id>]`, then the
//     question.
//   - AnswerMarker heads an answer typed into an answer box on the board: `[Answer on board "<board>" · <question> · turn
//     <id>]`, then the person's words.
//
// The frontend's boardforwardmarker.ts parses the formats these write.
package boardforward
