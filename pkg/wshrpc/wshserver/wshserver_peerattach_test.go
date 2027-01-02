// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestAttachName(t *testing.T) {
	for in, want := range map[string]string{
		"Screenshot 1.07.02 PM.png": "Screenshot 1.07.02 PM.png",
		"báo cáo.pdf":               "báo cáo.pdf",
		`a:b/c\d?.png`:              "a-b-c-d-.png",
		"line\nbreak.txt":           "line-break.txt",
		"../../etc/passwd":          "..-..-etc-passwd",
		"notes. ":                   "notes",
		"..":                        "",
		"":                          "",
	} {
		if got := attachName(in); got != want {
			t.Errorf("attachName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestPeerAgentsAttach(t *testing.T) {
	prev := peer.AttachFn
	t.Cleanup(func() { peer.AttachFn = prev })
	var got peer.AttachRequest
	peer.AttachFn = func(_ context.Context, machine string, req peer.AttachRequest) (string, error) {
		got = req
		return machine + ":" + req.Name, nil
	}
	attach := func(d wshrpc.CommandPeerAgentsAttachData) (string, error) {
		got = peer.AttachRequest{}
		d.Machine = "pc"
		out, err := (&WshServer{}).PeerAgentsAttachCommand(context.Background(), d)
		if err != nil {
			return "", err
		}
		return out.Path, nil
	}
	dir := t.TempDir()
	file := filepath.Join(dir, "a b.txt")
	if err := os.WriteFile(file, []byte("picked"), 0600); err != nil {
		t.Fatal(err)
	}
	if path, err := attach(wshrpc.CommandPeerAgentsAttachData{Path: file}); err != nil || path != "pc:a b.txt" || string(got.Data) != "picked" {
		t.Errorf("a picked file: %q %v, sent %q", path, err, got.Data)
	}
	pasted := wshrpc.CommandPeerAgentsAttachData{FileName: "image.png", Data64: base64.StdEncoding.EncodeToString([]byte{1, 2})}
	if path, err := attach(pasted); err != nil || path != "pc:image.png" || len(got.Data) != 2 {
		t.Errorf("a pasted file: %q %v, sent %v", path, err, got.Data)
	}
	if _, err := attach(wshrpc.CommandPeerAgentsAttachData{Path: dir}); err == nil || got.Name != "" {
		t.Errorf("a folder: %v, sent %q", err, got.Name)
	}
	big := filepath.Join(dir, "big.bin")
	f, err := os.Create(big)
	if err == nil {
		err = errors.Join(f.Truncate(peer.MaxAttachBytes+1), f.Close())
	}
	if err != nil {
		t.Fatal(err)
	}
	if _, err := attach(wshrpc.CommandPeerAgentsAttachData{Path: big}); !errors.Is(err, peer.ErrAttachTooBig) || got.Name != "" {
		t.Errorf("a file over the limit: %v, sent %q", err, got.Name)
	}
}

func TestPeerActStopTakesThePhonesWay(t *testing.T) {
	act, stop := peer.ActFn, peer.StopFn
	t.Cleanup(func() { peer.ActFn, peer.StopFn = act, stop })
	peer.ActFn = func(context.Context, string, peer.ActRequest) (*wshrpc.CommandPeerAgentsActRtnData, error) {
		t.Error("a stop went the other acts' way, which an older build refuses")
		return nil, nil
	}
	var got string
	peer.StopFn = func(_ context.Context, machine, tab string) error { got = machine + ":" + tab; return nil }
	out, err := (&WshServer{}).PeerAgentsActCommand(context.Background(), wshrpc.CommandPeerAgentsActData{Machine: "pc", Tab: "t1", Act: wshrpc.PeerAct_Stop})
	if err != nil || out == nil || got != "pc:t1" {
		t.Errorf("stop: %v %v, went to %q", out, err, got)
	}
}
