// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"fmt"
	"log"
	"regexp"
	"slices"
	"strconv"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

var WorkspaceColors = [...]string{
	"#58C142", // Green (accent)
	"#00FFDB", // Teal
	"#429DFF", // Blue
	"#BF55EC", // Purple
	"#FF453A", // Red
	"#FF9500", // Orange
	"#FFE900", // Yellow
}

var WorkspaceIcons = [...]string{
	"custom@wave-logo-solid",
	"triangle",
	"star",
	"heart",
	"bolt",
	"solid@cloud",
	"moon",
	"layer-group",
	"rocket",
	"flask",
	"paperclip",
	"chart-line",
	"graduation-cap",
	"mug-hot",
}

func CreateWorkspace(ctx context.Context, name string, icon string, color string, applyDefaults bool, isInitialLaunch bool) (*waveobj.Workspace, error) {
	ws := &waveobj.Workspace{
		OID:    uuid.NewString(),
		TabIds: []string{},
		Name:   "",
		Icon:   "",
		Color:  "",
	}
	err := wstore.DBInsert(ctx, ws)
	if err != nil {
		return nil, fmt.Errorf("error inserting workspace: %w", err)
	}
	_, err = CreateTab(ctx, ws.OID, "", true, isInitialLaunch)
	if err != nil {
		return nil, fmt.Errorf("error creating tab: %w", err)
	}

	ws, _, err = UpdateWorkspace(ctx, ws.OID, name, icon, color, applyDefaults)
	return ws, err
}

// Returns updated workspace, whether it was updated, error.
func UpdateWorkspace(ctx context.Context, workspaceId string, name string, icon string, color string, applyDefaults bool) (*waveobj.Workspace, bool, error) {
	ws, err := GetWorkspace(ctx, workspaceId)
	updated := false
	if err != nil {
		return nil, updated, fmt.Errorf("workspace %s not found: %w", workspaceId, err)
	}
	if name != "" {
		ws.Name = name
		updated = true
	} else if applyDefaults && ws.Name == "" {
		ws.Name = fmt.Sprintf("New Workspace (%s)", ws.OID[0:5])
		updated = true
	}
	if icon != "" {
		ws.Icon = icon
		updated = true
	} else if applyDefaults && ws.Icon == "" {
		ws.Icon = WorkspaceIcons[0]
		updated = true
	}
	if color != "" {
		ws.Color = color
		updated = true
	} else if applyDefaults && ws.Color == "" {
		wsList, err := ListWorkspaces(ctx)
		if err != nil {
			log.Printf("error listing workspaces: %v", err)
			wsList = waveobj.WorkspaceList{}
		}
		ws.Color = WorkspaceColors[len(wsList)%len(WorkspaceColors)]
		updated = true
	}
	if updated {
		wstore.DBUpdate(ctx, ws)
	}
	return ws, updated, nil
}

// If force is true, it will delete even if workspace is named.
// If workspace is empty, it will be deleted, even if it is named.
// Returns true if workspace was deleted, false if it was not deleted.
func DeleteWorkspace(ctx context.Context, workspaceId string, force bool) (bool, string, error) {
	log.Printf("DeleteWorkspace %s\n", workspaceId)
	workspace, err := wstore.DBMustGet[*waveobj.Workspace](ctx, workspaceId)
	if err != nil && wstore.ErrNotFound == err {
		return true, "", fmt.Errorf("workspace already deleted %w", err)
	}
	// @jalileh list needs to be saved early on i assume
	workspaces, err := ListWorkspaces(ctx)
	if err != nil {
		return false, "", fmt.Errorf("error retrieving workspaceList: %w", err)
	}

	if workspace.Name != "" && workspace.Icon != "" && !force && len(workspace.TabIds) > 0 {
		log.Printf("Ignoring DeleteWorkspace for workspace %s as it is named\n", workspaceId)
		return false, "", nil
	}

	for _, tabId := range workspace.TabIds {
		log.Printf("deleting tab %s\n", tabId)
		_, err := DeleteTab(ctx, workspaceId, tabId, false)
		if err != nil {
			return false, "", fmt.Errorf("error closing tab: %w", err)
		}
	}
	windowId, _ := wstore.DBFindWindowForWorkspaceId(ctx, workspaceId)
	err = wstore.DBDelete(ctx, waveobj.OType_Workspace, workspaceId)
	if err != nil {
		return false, "", fmt.Errorf("error deleting workspace: %w", err)
	}
	log.Printf("deleted workspace %s\n", workspaceId)
	if windowId != "" {

		UnclaimedWorkspace, findAfter := "", false
		for _, ws := range workspaces {
			if ws.WorkspaceId == workspaceId {
				if UnclaimedWorkspace != "" {
					break
				}
				findAfter = true
				continue
			}
			if findAfter && ws.WindowId == "" {
				UnclaimedWorkspace = ws.WorkspaceId
				break
			} else if ws.WindowId == "" {
				UnclaimedWorkspace = ws.WorkspaceId
			}
		}

		if UnclaimedWorkspace != "" {
			return true, UnclaimedWorkspace, nil
		} else {
			err = CloseWindow(ctx, windowId)
		}

		if err != nil {
			return false, "", fmt.Errorf("error closing window: %w", err)
		}
	}
	return true, "", nil
}

func GetWorkspace(ctx context.Context, wsID string) (*waveobj.Workspace, error) {
	return wstore.DBMustGet[*waveobj.Workspace](ctx, wsID)
}

var tabNameRe = regexp.MustCompile(`^T(\d+)$`)

// getNextTabName returns the next auto-generated tab name (e.g. "T3") given a
// slice of existing tab names. It filters to names matching T[N] where N is a
// positive integer, finds the maximum N, and returns T[max+1]. If no matching
// names exist it returns "T1".
func getNextTabName(tabNames []string) string {
	maxNum := 0
	for _, name := range tabNames {
		m := tabNameRe.FindStringSubmatch(name)
		if m == nil {
			continue
		}
		n, err := strconv.Atoi(m[1])
		if err != nil || n <= 0 {
			continue
		}
		if n > maxNum {
			maxNum = n
		}
	}
	return "T" + strconv.Itoa(maxNum+1)
}

// returns tabid
func CreateTab(ctx context.Context, workspaceId string, tabName string, activateTab bool, isInitialLaunch bool) (string, error) {
	if tabName == "" {
		ws, err := GetWorkspace(ctx, workspaceId)
		if err != nil {
			return "", fmt.Errorf("workspace %s not found: %w", workspaceId, err)
		}
		tabNames := make([]string, 0, len(ws.TabIds))
		for _, tabId := range ws.TabIds {
			tab, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabId)
			if err != nil || tab == nil {
				continue
			}
			tabNames = append(tabNames, tab.Name)
		}
		tabName = getNextTabName(tabNames)
	}

	tab, err := createTabObj(ctx, workspaceId, tabName, nil)
	if err != nil {
		return "", fmt.Errorf("error creating tab: %w", err)
	}
	if activateTab {
		err = SetActiveTab(ctx, workspaceId, tab.OID)
		if err != nil {
			return "", fmt.Errorf("error setting active tab: %w", err)
		}
	}

	if !isInitialLaunch {
		shellDef := &waveobj.BlockDef{Meta: waveobj.MetaMapType{
			waveobj.MetaKey_View:       "term",
			waveobj.MetaKey_Controller: "shell",
		}}
		_, err = CreateBlock(ctx, tab.OID, shellDef, &waveobj.RuntimeOpts{})
		if err != nil {
			return tab.OID, fmt.Errorf("error creating new tab block: %w", err)
		}
	}
	return tab.OID, nil
}

// A write to a stored workspace reads it and writes it back in one transaction (wstore.DBUpdateFn), with any slow work
// done before. The row is written whole, so a copy read earlier would undo what changed since: on 2026-12-28 a closing
// tab wrote back the roster it had read before another agent's tab was opened, and that agent ran on with no row.

func createTabObj(ctx context.Context, workspaceId string, name string, meta waveobj.MetaMapType) (*waveobj.Tab, error) {
	tab := &waveobj.Tab{
		OID:      uuid.NewString(),
		Name:     name,
		BlockIds: []string{},
		Meta:     meta,
	}
	err := wstore.WithTx(ctx, func(tx *wstore.TxWrap) error {
		if err := wstore.DBInsert(tx.Context(), tab); err != nil {
			return err
		}
		return wstore.DBUpdateFn(tx.Context(), workspaceId, func(ws *waveobj.Workspace) {
			ws.TabIds = append(ws.TabIds, tab.OID)
		})
	})
	if err != nil {
		return nil, fmt.Errorf("adding a tab to workspace %s: %w", workspaceId, err)
	}
	return tab, nil
}

// WorkerTabCloseHook, when set (by pkg/orchestrate at init), hears a tab about to close while it still names the
// run it works for: the close deletes the tab's block before its process ends, so the exit hook cannot find the
// run. Injected to keep wcore free of an orchestrate import.
var WorkerTabCloseHook func(ctx context.Context, tabId string)

// AgentTabCloseHook, when set (by pkg/wshrpc/wshserver at init), hears an agent tab about to close, right after
// WorkerTabCloseHook and while the tab and its blocks are still stored, so the workers it started can be settled
// before the close. Injected to keep wcore free of an agentworker import.
var AgentTabCloseHook func(ctx context.Context, tabId string)

// sendTabUpdates broadcasts what a DeleteTab changed. A var so a test needs no event broker.
var sendTabUpdates = func(updates waveobj.UpdatesRtnType) { wps.Broker.SendUpdateEvents(updates) }

// Must delete all blocks individually first.
// recursive: if true, will recursively close parent window, workspace, if they are empty.
// Returns new active tab id, error.
// The app drops a tab only on a broadcast workspace update, so a caller that collects no updates of its own (every
// backend close: a worker, a lead, a sweep) gets them broadcast here, also after a failure part-way, since the
// blocks already closed are gone. A caller that collects them (a service) broadcasts them itself.
func DeleteTab(ctx context.Context, workspaceId string, tabId string, recursive bool) (string, error) {
	if waveobj.ContextGetUpdates(ctx) == nil {
		ctx = waveobj.ContextWithUpdates(ctx)
		defer func() { sendTabUpdates(waveobj.ContextGetUpdatesRtn(ctx)) }()
	}
	ws, _ := wstore.DBGet[*waveobj.Workspace](ctx, workspaceId)
	if ws == nil {
		return "", fmt.Errorf("workspace not found: %q", workspaceId)
	}

	// ensure tab is in workspace: on its roster, or parked (parktabs.go)
	if !slices.Contains(ws.TabIds, tabId) && !slices.Contains(ws.ParkedTabIds, tabId) {
		return "", fmt.Errorf("tab %s not found in workspace %s", tabId, workspaceId)
	}

	// close blocks (sends events + stops block controllers)
	tab, _ := wstore.DBGet[*waveobj.Tab](ctx, tabId)
	if tab != nil {
		// before the blocks go: the first one names the agent's transcript, which keys the record
		if err := wstore.RecordTabSessionEffort(ctx, tab); err != nil {
			log.Printf("recording the initiative of tab %s's session: %v", tabId, err)
		}
		if WorkerTabCloseHook != nil {
			WorkerTabCloseHook(ctx, tabId)
		}
		if AgentTabCloseHook != nil {
			AgentTabCloseHook(ctx, tabId)
		}
		for _, blockId := range tab.BlockIds {
			err := DeleteBlock(ctx, blockId, false)
			if err != nil {
				return "", fmt.Errorf("error deleting block %s: %w", blockId, err)
			}
		}
	}

	// the workspace as it is now, not the ws read above: the hooks and the block deletes take a while
	newActiveTabId := ""
	err := wstore.WithTx(ctx, func(tx *wstore.TxWrap) error {
		err := wstore.DBUpdateFn(tx.Context(), workspaceId, func(ws *waveobj.Workspace) {
			tabIdx, _ := takeTabId(ws, tabId)
			// if the tab is active, determine new active tab
			if ws.ActiveTabId == tabId {
				ws.ActiveTabId = ""
				if len(ws.TabIds) > 0 {
					ws.ActiveTabId = ws.TabIds[max(0, min(tabIdx-1, len(ws.TabIds)-1))]
				}
			}
			newActiveTabId = ws.ActiveTabId
		})
		if err != nil {
			return err
		}
		return wstore.DBDelete(tx.Context(), waveobj.OType_Tab, tabId)
	})
	if err != nil {
		return "", fmt.Errorf("taking tab %s off workspace %s: %w", tabId, workspaceId, err)
	}

	// if no tabs remaining, close window
	if recursive && newActiveTabId == "" {
		log.Printf("no tabs remaining in workspace %s, closing window\n", workspaceId)
		windowId, err := wstore.DBFindWindowForWorkspaceId(ctx, workspaceId)
		if err != nil {
			return newActiveTabId, fmt.Errorf("unable to find window for workspace id %v: %w", workspaceId, err)
		}
		err = CloseWindow(ctx, windowId)
		if err != nil {
			return newActiveTabId, err
		}
	}
	return newActiveTabId, nil
}

func SetActiveTab(ctx context.Context, workspaceId string, tabId string) error {
	if tabId != "" && workspaceId != "" {
		tab, _ := wstore.DBGet[*waveobj.Tab](ctx, tabId)
		if tab == nil {
			return fmt.Errorf("tab not found: %q", tabId)
		}
		err := wstore.DBUpdateFn(ctx, workspaceId, func(ws *waveobj.Workspace) { ws.ActiveTabId = tabId })
		if err != nil {
			return fmt.Errorf("activating tab %s in workspace %s: %w", tabId, workspaceId, err)
		}
	}
	return nil
}

// UpdateWorkspaceTabIds puts the workspace's tabs in the order of tabIds. The app sends the whole list it last saw, so
// this only reorders: a tab opened since keeps its row, at the end, and one closed since does not come back.
func UpdateWorkspaceTabIds(ctx context.Context, workspaceId string, tabIds []string) error {
	err := wstore.DBUpdateFn(ctx, workspaceId, func(ws *waveobj.Workspace) {
		next := make([]string, 0, len(ws.TabIds))
		for _, id := range append(slices.Clone(tabIds), ws.TabIds...) {
			if slices.Contains(ws.TabIds, id) && !slices.Contains(next, id) {
				next = append(next, id)
			}
		}
		ws.TabIds = next
	})
	if err != nil {
		return fmt.Errorf("reordering the tabs of workspace %s: %w", workspaceId, err)
	}
	return nil
}

func ListWorkspaces(ctx context.Context) (waveobj.WorkspaceList, error) {
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return nil, err
	}
	windows, err := wstore.DBGetAllObjsByType[*waveobj.Window](ctx, waveobj.OType_Window)
	if err != nil {
		return nil, err
	}
	workspaceToWindow := make(map[string]string)
	for _, window := range windows {
		workspaceToWindow[window.WorkspaceId] = window.OID
	}

	var wl waveobj.WorkspaceList
	for _, workspace := range workspaces {
		if workspace.Name == "" || workspace.Icon == "" || workspace.Color == "" {
			continue
		}
		windowId, ok := workspaceToWindow[workspace.OID]
		if !ok {
			windowId = ""
		}
		wl = append(wl, &waveobj.WorkspaceListEntry{
			WorkspaceId: workspace.OID,
			WindowId:    windowId,
		})
	}
	return wl, nil
}
