// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package claudeaccount

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// The names given to /login accounts, by lowercased email: /login can move to another account, and a name
// must not move with it. Kept beside the token accounts' list.
func loginNamesPath() string {
	return filepath.Join(filepath.Dir(storePath()), "claude-login-names.json")
}

func loadLoginNames() (map[string]string, error) {
	raw, err := os.ReadFile(loginNamesPath())
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var names map[string]string
	if err := json.Unmarshal(raw, &names); err != nil {
		return nil, fmt.Errorf("reading %s: %w", loginNamesPath(), err)
	}
	return names, nil
}

func LoginNames() (map[string]string, error) {
	mu.Lock()
	defer mu.Unlock()
	return loadLoginNames()
}

// SetLoginName names the /login account with this email; "" clears its name.
func SetLoginName(email, name string) error {
	email = normalizeEmail(email)
	if email == "" {
		return fmt.Errorf("the /login account's email is not known, so it cannot be named")
	}
	mu.Lock()
	defer mu.Unlock()
	names, err := loadLoginNames()
	if err != nil {
		return err
	}
	if names == nil {
		names = map[string]string{}
	}
	if name = strings.TrimSpace(name); name == "" {
		delete(names, email)
	} else {
		names[email] = name
	}
	raw, err := json.MarshalIndent(names, "", "  ")
	if err != nil {
		return err
	}
	tmp := loginNamesPath() + ".tmp"
	if err := os.WriteFile(tmp, raw, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, loginNamesPath())
}
