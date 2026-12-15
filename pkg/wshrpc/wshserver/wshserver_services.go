// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"

	"github.com/wavetermdev/waveterm/pkg/arctools"
	"github.com/wavetermdev/waveterm/pkg/pagefavicon"
	"github.com/wavetermdev/waveterm/pkg/services"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var errServicesNotRunning = errors.New("services are not running yet")

func (ws *WshServer) ServicesStatusCommand(ctx context.Context) (*wshrpc.ServicesData, error) {
	sup := services.Current()
	if sup == nil {
		return nil, errServicesNotRunning
	}
	return &wshrpc.ServicesData{Services: sup.Status()}, nil
}

func (ws *WshServer) ServiceOpenCommand(ctx context.Context, data wshrpc.CommandServiceData) (*wshrpc.ServiceStatus, error) {
	sup := services.Current()
	if sup == nil {
		return nil, errServicesNotRunning
	}
	status, err := sup.Open(ctx, data.Id)
	if err != nil {
		return nil, err
	}
	return &status, nil
}

func (ws *WshServer) ServiceStartCommand(ctx context.Context, data wshrpc.CommandServiceData) error {
	sup := services.Current()
	if sup == nil {
		return errServicesNotRunning
	}
	return sup.Start(ctx, data.Id)
}

func (ws *WshServer) ServiceStopCommand(ctx context.Context, data wshrpc.CommandServiceData) error {
	sup := services.Current()
	if sup == nil {
		return errServicesNotRunning
	}
	return sup.Stop(ctx, data.Id)
}

func (ws *WshServer) ServiceRestartCommand(ctx context.Context, data wshrpc.CommandServiceData) error {
	sup := services.Current()
	if sup == nil {
		return errServicesNotRunning
	}
	return sup.Restart(ctx, data.Id)
}

// ServiceFaviconCommand reads the favicon of a service that is up, on this machine only (arctools.AppURL): the page
// is the one the app surface embeds, so nothing is read that the cockpit would not show anyway.
func (ws *WshServer) ServiceFaviconCommand(ctx context.Context, data wshrpc.CommandServiceData) (*wshrpc.ServiceFaviconData, error) {
	sup := services.Current()
	if sup == nil {
		return nil, errServicesNotRunning
	}
	for _, s := range sup.Status() {
		if s.Id != data.Id {
			continue
		}
		if (s.State != services.StateRunning && s.State != services.StateElsewhere) || !arctools.AppURL(s.Url) {
			return &wshrpc.ServiceFaviconData{}, nil
		}
		icon, err := pagefavicon.Read(ctx, nil, s.Url)
		if err != nil {
			return nil, err
		}
		return &wshrpc.ServiceFaviconData{DataUrl: icon}, nil
	}
	return nil, fmt.Errorf("no service %q", data.Id)
}

func (ws *WshServer) ServiceSeenCommand(ctx context.Context, data wshrpc.CommandServiceSeenData) error {
	sup := services.Current()
	if sup == nil {
		return errServicesNotRunning
	}
	sup.Seen(ctx, data.Ids)
	return nil
}
