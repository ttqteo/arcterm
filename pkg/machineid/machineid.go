// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package machineid names the machine arcterm runs on, for the records several machines share through the vault.
package machineid

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/host"
)

const hostIDTimeout = 3 * time.Second

// Self is this machine's id: a short hash of the OS's own machine id, so the vault never holds that id itself. The
// installed app and a dev app beside it share the vault and the machine, so both read the same one. "" when the OS does
// not say. Read once: macOS runs ioreg for it.
var Self = sync.OnceValue(func() string {
	ctx, cancel := context.WithTimeout(context.Background(), hostIDTimeout)
	defer cancel()
	id, err := host.HostIDWithContext(ctx)
	if err != nil {
		log.Printf("machineid: reading the host id: %v", err)
		return ""
	}
	return hashID(id)
})

func hashID(id string) string {
	id = strings.ToLower(strings.TrimSpace(id))
	if id == "" {
		return ""
	}
	sum := sha256.Sum256([]byte("arcterm:" + id))
	return hex.EncodeToString(sum[:])[:12]
}
