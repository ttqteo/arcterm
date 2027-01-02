// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// A file the person attaches to a prompt for an agent on another machine: it is copied there first, and the prompt names
// the copy, since the agent reads only its own machine's disk.

// PeerAttach is peer.AttachHook: it keeps the file where this machine keeps the ones attached here.
func PeerAttach(_ context.Context, req peer.AttachRequest) (string, error) {
	name := attachName(req.Name)
	if name == "" {
		return "", errors.New("the file has no name")
	}
	return writeAttachment(name, req.Data, true)
}

// attachName makes a file's name on another machine one this machine can write, whichever system either runs: a Mac's
// name may hold characters Windows refuses, or reads as something else (a colon names a stream of another file).
func attachName(name string) string {
	name = strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '-'
		}
		return r
	}, name)
	// Windows drops a dot or a space at the end
	return strings.TrimRight(strings.TrimSpace(name), ". ")
}

func (ws *WshServer) PeerAgentsAttachCommand(ctx context.Context, data wshrpc.CommandPeerAgentsAttachData) (*wshrpc.CommandPeerAgentsAttachRtnData, error) {
	req, err := readAttach(data)
	if err != nil {
		return nil, err
	}
	path, err := peer.AttachFn(ctx, data.Machine, req)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandPeerAgentsAttachRtnData{Path: path}, nil
}

func readAttach(data wshrpc.CommandPeerAgentsAttachData) (peer.AttachRequest, error) {
	if data.Path == "" {
		raw, err := base64.StdEncoding.DecodeString(data.Data64)
		if err != nil {
			return peer.AttachRequest{}, fmt.Errorf("the file is not valid base64: %w", err)
		}
		return peer.AttachRequest{Name: data.FileName, Data: raw}, nil
	}
	st, err := os.Stat(data.Path)
	if err != nil {
		return peer.AttachRequest{}, err
	}
	name := filepath.Base(data.Path)
	if !st.Mode().IsRegular() {
		return peer.AttachRequest{}, fmt.Errorf("%s is not a file", name)
	}
	// asked before the read, so a huge file is not read only to be refused
	if st.Size() > peer.MaxAttachBytes {
		return peer.AttachRequest{}, peer.ErrAttachTooBig
	}
	raw, err := os.ReadFile(data.Path)
	if err != nil {
		return peer.AttachRequest{}, err
	}
	return peer.AttachRequest{Name: name, Data: raw}, nil
}
