// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package boardstore owns the board files. A project's boards live in <data>/boards/<project>/: each board is
// <id>.excalidraw (its "arc" record first), a <id>.talk.json sidecar that only wavesrv writes (the board's turns, the
// agent it is tied to and the drawer's session) and a <id>.answers/ inbox where a drawer answer waits until the
// frontend lands it. The frontend owns the drawing: it saves with the rev it read, and a save from a stale rev writes
// nothing, so a hand edit and a drawer answer never overwrite each other.
//
// Every file here is replaced by fileutil.AtomicWriteFile while others read it, so every read goes through
// fileutil.ReadFileShared. On Windows os.ReadFile opens without delete sharing, so it fails with "being used by another
// process" if it opens a file in the moment a replace holds it: the board list returns that error, a drawer turn that
// reads the board fails with "the board's file won't open", and an answer in the inbox is left out of it. It also
// holds a replace back (RenameReplacing retries) while it reads.
package boardstore
