// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func toClaudeAccountData(a claudeaccount.Account) wshrpc.ClaudeAccountData {
	return wshrpc.ClaudeAccountData{Id: a.Id, Label: a.Label, CreatedTs: a.CreatedTs, Email: a.Email}
}

func (ws *WshServer) ClaudeAccountListCommand(ctx context.Context) (*wshrpc.CommandClaudeAccountListRtnData, error) {
	list, err := claudeaccount.List()
	if err != nil {
		return nil, fmt.Errorf("listing claude accounts: %w", err)
	}
	accounts := make([]wshrpc.ClaudeAccountData, 0, len(list))
	for _, a := range list {
		d := toClaudeAccountData(a)
		d.NoToken = !claudeaccount.HasToken(a.Id)
		accounts = append(accounts, d)
	}
	names, err := claudeaccount.LoginNames()
	if err != nil {
		return nil, fmt.Errorf("reading the /login account names: %w", err)
	}
	return &wshrpc.CommandClaudeAccountListRtnData{
		Accounts:   accounts,
		Active:     claudeaccount.Active(),
		LoginEmail: claudequota.LoginEmail(),
		LoginNames: names,
	}, nil
}

func (ws *WshServer) ClaudeAccountAddCommand(ctx context.Context, data wshrpc.CommandClaudeAccountAddData) (*wshrpc.ClaudeAccountData, error) {
	token := claudeaccount.NormalizeToken(data.Token)
	// a value that is not shaped like a token is refused by Add without a network call
	if strings.HasPrefix(token, claudeaccount.TokenPrefix) {
		if err := claudeaccount.CheckToken(ctx, token); err != nil {
			return nil, err
		}
	}
	a, err := claudeaccount.Add(data.Label, token, data.Email)
	if err != nil {
		return nil, err
	}
	rtn := toClaudeAccountData(a)
	return &rtn, nil
}

func (ws *WshServer) ClaudeAccountRenameCommand(ctx context.Context, data wshrpc.CommandClaudeAccountRenameData) error {
	if data.Id == "" {
		return claudeaccount.SetLoginName(loginEmail(), data.Label)
	}
	return claudeaccount.Rename(data.Id, data.Label)
}

func (ws *WshServer) ClaudeAccountSetEmailCommand(ctx context.Context, data wshrpc.CommandClaudeAccountSetEmailData) error {
	return claudeaccount.SetEmail(data.Id, data.Email)
}

func (ws *WshServer) ClaudeAccountRemoveCommand(ctx context.Context, data wshrpc.CommandClaudeAccountRemoveData) error {
	// switch to Default first, so nothing spawned after this runs on a token that is about to be deleted
	settings := wconfig.GetWatcher().GetFullConfig().Settings
	if claudeaccount.Active() == data.Id || settings.ClaudeActiveAccount == data.Id {
		err := wconfig.SetBaseConfigValue(waveobj.MetaMapType{wconfig.ConfigKey_ClaudeActiveAccount: ""})
		if err != nil {
			return fmt.Errorf("switching to the Default claude account: %w", err)
		}
		// the config watcher applies the change asynchronously; don't leave the token in the
		// environment until it catches up
		claudeaccount.ApplyEnv("")
	}
	// projects tied to it go back to following the active account (a launch would fall back anyway once the token
	// is gone, but the setting would still name an account that no longer exists)
	for name, p := range wconfig.GetWatcher().GetFullConfig().Projects {
		if p.ClaudeAccount == data.Id {
			if err := wconfig.SetProjectConfigValue(name, waveobj.MetaMapType{"claudeaccount": nil}); err != nil {
				return fmt.Errorf("untying project %q from the account: %w", name, err)
			}
		}
	}
	return claudeaccount.Remove(data.Id)
}
