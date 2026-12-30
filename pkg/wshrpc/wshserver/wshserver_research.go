// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"path/filepath"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/research"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// the ledgers and their checks, for wavesrv's life. A checks file that cannot be read is logged and no check is kept.
// A check does not go through `wsh tokengate`: it is the person's own press.
var researchService = sync.OnceValue(func() *research.Service {
	svc, err := research.OpenService(wavebase.GetWaveDataDir())
	if err != nil {
		log.Printf("%v\n", err)
	}
	return svc
})

func researchRoot(root string) error {
	if !filepath.IsAbs(root) {
		return fmt.Errorf("research: the project folder %q is not an absolute path", root)
	}
	return nil
}

func (ws *WshServer) ResearchLedgerCommand(ctx context.Context, data wshrpc.CommandResearchLedgerData) (*wshrpc.ResearchLedger, error) {
	if err := researchRoot(data.Root); err != nil {
		return nil, err
	}
	return researchService().Ledger(ctx, data.Root, data.Since)
}

func (ws *WshServer) ResearchCheckStartCommand(ctx context.Context, data wshrpc.CommandResearchCheckData) error {
	if err := researchRoot(data.Root); err != nil {
		return err
	}
	return researchService().Start(ctx, data.Root, data.Paper)
}

func (ws *WshServer) ResearchCheckStopCommand(ctx context.Context, data wshrpc.CommandResearchCheckData) error {
	if err := researchRoot(data.Root); err != nil {
		return err
	}
	researchService().Stop(data.Root, data.Paper)
	return nil
}

func (ws *WshServer) ResearchIgnoreCommand(ctx context.Context, data wshrpc.CommandResearchIgnoreData) error {
	if err := researchRoot(data.Root); err != nil {
		return err
	}
	return researchService().Ignore(data.Root, data.Paper, data.Key, data.Ignore)
}
