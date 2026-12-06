// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package claudecmds

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

// The session snapshot is what a running Claude session reports about itself for the Agent rail's Skills and MCP
// switches: its skills with their overrides and its MCP servers with their state. The arc mod builds it when asked
// over its agentctl stream and publishes it per agent block through `wsh claudesession set`. Its shape is the
// frontend's; here it is opaque JSON text, held in memory only, like the live command list, so a wavesrv restart
// drops it and the rail's next request refills it.

// maxSessionSnapshotBytes bounds one published snapshot; one with ~40 skills and ~10 servers is ~20 KB.
const maxSessionSnapshotBytes = 1 << 20

// SessionSnapshot is a block's newest snapshot and when wavesrv received it, in unix ms.
type SessionSnapshot struct {
	Ts       int64
	Snapshot string
}

var (
	sessionMu   sync.Mutex
	sessionLast = map[string]SessionSnapshot{}
)

// SetSession keeps snapshot as blockID's newest, stamped with the time now, replacing the one before. It refuses an
// empty block id, a snapshot over maxSessionSnapshotBytes and text that is not a JSON object.
func SetSession(blockID, snapshot string) error {
	if blockID == "" {
		return errors.New("a session snapshot needs a block id")
	}
	if len(snapshot) > maxSessionSnapshotBytes {
		return fmt.Errorf("a session snapshot is at most %d bytes, got %d", maxSessionSnapshotBytes, len(snapshot))
	}
	if !strings.HasPrefix(strings.TrimSpace(snapshot), "{") || !json.Valid([]byte(snapshot)) {
		return fmt.Errorf("a session snapshot for block %s is not a JSON object", blockID)
	}
	sessionMu.Lock()
	sessionLast[blockID] = SessionSnapshot{Ts: time.Now().UnixMilli(), Snapshot: snapshot}
	sessionMu.Unlock()
	return nil
}

// GetSession is blockID's newest snapshot, and whether it has one.
func GetSession(blockID string) (SessionSnapshot, bool) {
	sessionMu.Lock()
	defer sessionMu.Unlock()
	s, ok := sessionLast[blockID]
	return s, ok
}
