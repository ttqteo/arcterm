// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// regroundTabOf is the tab a block sits in and that tab's meta. A var so tests need no store.
var regroundTabOf = readRegroundTab

func readRegroundTab(ctx context.Context, blockId string) (string, waveobj.MetaMapType, error) {
	tabId, err := wstore.DBFindTabForBlockId(ctx, blockId)
	if err != nil {
		return "", nil, fmt.Errorf("finding the tab of block %s: %w", blockId, err)
	}
	tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if err != nil {
		return "", nil, fmt.Errorf("loading tab %s: %w", tabId, err)
	}
	if tab == nil {
		return "", nil, nil
	}
	return tabId, tab.Meta, nil
}

// EffortRegroundCommand answers the re-ground hook that runs in every Claude session after a compaction. It answers
// the text only for the tab of a handed-off conductor: the tab is flagged as a conductor's, its initiative's record
// names that tab, and the kickoff is done. Every other terminal gets "" with no error, as a hook that fires everywhere
// must.
func (ws *WshServer) EffortRegroundCommand(ctx context.Context, data wshrpc.CommandEffortRegroundData) (string, error) {
	oref, err := waveobj.ParseORef(data.SourceBlock)
	if err != nil || oref.OType != waveobj.OType_Block {
		return "", fmt.Errorf("EC-REGROUND-SOURCE: sourceblock must be a block oref (block:<id>), got %q", data.SourceBlock)
	}
	tabId, meta, err := regroundTabOf(ctx, oref.OID)
	if err != nil {
		return "", err
	}
	effortOID, ok := conductor.IsConductorTab(meta)
	if !ok || effortOID == "" {
		return "", nil
	}
	e, err := effortstore.Get(ctx, effortOID)
	if err != nil {
		// a conductor tab whose initiative is gone has nothing to re-read
		if errors.Is(err, wstore.ErrNotFound) {
			return "", nil
		}
		return "", fmt.Errorf("loading initiative %s: %w", effortOID, err)
	}
	if e.Conductor == nil || e.Conductor.Tab != tabId || e.Conductor.HandoffTs == 0 {
		return "", nil
	}
	return conductor.RegroundText(e), nil
}
