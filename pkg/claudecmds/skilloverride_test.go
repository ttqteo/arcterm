// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package claudecmds

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeSettings(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readSettings(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func localSettings(cwd string) string {
	return filepath.Join(cwd, ".claude", "settings.local.json")
}

// userConfig points the user settings at a temp dir, so no test writes the real ones.
func userConfig(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", dir)
	return filepath.Join(dir, "settings.json")
}

func TestSkillOverrideProjectWrite(t *testing.T) {
	userConfig(t)
	for _, tc := range []struct {
		name, before, skill string
		on                  bool
		want                string
	}{
		{"missing file", "", "skim", true, "{\n  \"skillOverrides\": {\"skim\": \"on\"}\n}\n"},
		{
			"no skillOverrides key",
			"{\n  \"permissions\": {\"allow\": [\"Bash\"]},\n  \"model\": \"opus\"\n}\n",
			"skim", false,
			"{\n  \"permissions\": {\"allow\": [\"Bash\"]},\n  \"model\": \"opus\",\n  \"skillOverrides\": {\"skim\": \"off\"}\n}\n",
		},
		{
			"replaces the skill's entry",
			"{\r\n\t\"skillOverrides\": {\r\n\t\t\"other\": \"user-invocable-only\",\r\n\t\t\"skim\": \"off\"\r\n\t},\r\n\t\"z\": 1\r\n}",
			"skim", true,
			"{\r\n\t\"skillOverrides\": {\r\n\t\t\"other\": \"user-invocable-only\",\r\n\t\t\"skim\": \"on\"\r\n\t},\r\n\t\"z\": 1\r\n}",
		},
		{
			"adds beside other skills",
			"{\n  \"skillOverrides\": {\n    \"other\": \"off\"\n  }\n}\n",
			"skim", true,
			"{\n  \"skillOverrides\": {\n    \"other\": \"off\",\n    \"skim\": \"on\"\n  }\n}\n",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cwd := t.TempDir()
			if tc.before != "" {
				writeSettings(t, localSettings(cwd), tc.before)
			}
			if err := SetSkillOverride(cwd, tc.skill, "project", tc.on); err != nil {
				t.Fatal(err)
			}
			if got := readSettings(t, localSettings(cwd)); got != tc.want {
				t.Errorf("\n got %q\nwant %q", got, tc.want)
			}
		})
	}
}

func TestSkillOverrideUserOffWritesUserAndDropsLocal(t *testing.T) {
	user := userConfig(t)
	writeSettings(t, user, "{\n  \"theme\": \"dark\"\n}\n")
	cwd := t.TempDir()
	writeSettings(t, localSettings(cwd), "{\n  \"skillOverrides\": {\n    \"skim\": \"on\",\n    \"other\": \"off\"\n  }\n}\n")
	if err := SetSkillOverride(cwd, "skim", "user", false); err != nil {
		t.Fatal(err)
	}
	if got, want := readSettings(t, user), "{\n  \"theme\": \"dark\",\n  \"skillOverrides\": {\"skim\": \"off\"}\n}\n"; got != want {
		t.Errorf("user settings:\n got %q\nwant %q", got, want)
	}
	if got, want := readSettings(t, localSettings(cwd)), "{\n  \"skillOverrides\": {\n    \"other\": \"off\"\n  }\n}\n"; got != want {
		t.Errorf("local settings:\n got %q\nwant %q", got, want)
	}
}

func TestSkillOverrideUserOnDropsBothEntries(t *testing.T) {
	user := userConfig(t)
	writeSettings(t, user, "{\"skillOverrides\": {\"skim\": \"off\", \"other\": \"off\"}}")
	cwd := t.TempDir()
	writeSettings(t, localSettings(cwd), "{\"skillOverrides\": {\"skim\": \"off\"}}")
	if err := SetSkillOverride(cwd, "skim", "user", true); err != nil {
		t.Fatal(err)
	}
	if got, want := readSettings(t, user), "{\"skillOverrides\": {\"other\": \"off\"}}"; got != want {
		t.Errorf("user settings:\n got %q\nwant %q", got, want)
	}
	if got, want := readSettings(t, localSettings(cwd)), "{\"skillOverrides\": {}}"; got != want {
		t.Errorf("local settings:\n got %q\nwant %q", got, want)
	}
}

func TestSkillOverrideRemovingFromMissingFilesCreatesNone(t *testing.T) {
	user := userConfig(t)
	cwd := t.TempDir()
	if err := SetSkillOverride(cwd, "skim", "user", true); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{user, localSettings(cwd)} {
		if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("%s exists after removing from a missing file (stat err %v)", path, err)
		}
	}
}

func TestSkillOverrideRefusesANonObjectFileUntouched(t *testing.T) {
	userConfig(t)
	for _, before := range []string{`[1]`, `{"skillOverrides": [1]}`, `{"a": `, ``} {
		cwd := t.TempDir()
		path := localSettings(cwd)
		writeSettings(t, path, before)
		err := SetSkillOverride(cwd, "skim", "project", true)
		if err == nil || !strings.Contains(err.Error(), path) {
			t.Errorf("%q: err = %v, want an error naming %s", before, err, path)
		}
		if got := readSettings(t, path); got != before {
			t.Errorf("%q: the file changed to %q", before, got)
		}
	}
}

func TestSkillOverrideRefusesBadInput(t *testing.T) {
	userConfig(t)
	cwd := t.TempDir()
	for _, tc := range []struct{ name, cwd, skill, scope string }{
		{"bad scope", cwd, "skim", "local"},
		{"relative cwd", "proj", "skim", "project"},
		{"missing cwd", filepath.Join(cwd, "gone"), "skim", "project"},
		{"empty skill", cwd, "", "project"},
		{"control character", cwd, "sk\nim", "user"},
	} {
		if err := SetSkillOverride(tc.cwd, tc.skill, tc.scope, true); err == nil {
			t.Errorf("%s: want an error", tc.name)
		}
	}
	if _, err := os.Stat(filepath.Join(cwd, ".claude")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a refused write touched the cwd (stat err %v)", err)
	}
}

func TestSkillOverrideKeepsAConcurrentChange(t *testing.T) {
	userConfig(t)
	cwd := t.TempDir()
	path := localSettings(cwd)
	writeSettings(t, path, "{\"a\": 1}")
	raced := false
	beforeSettingsWrite = func() {
		if !raced {
			raced = true
			writeSettings(t, path, "{\"a\": 1, \"b\": 2}")
		}
	}
	t.Cleanup(func() { beforeSettingsWrite = func() {} })
	if err := SetSkillOverride(cwd, "skim", "project", true); err != nil {
		t.Fatal(err)
	}
	if got, want := readSettings(t, path), "{\"a\": 1, \"b\": 2,\"skillOverrides\": {\"skim\": \"on\"}}"; got != want {
		t.Errorf("\n got %q\nwant %q", got, want)
	}
}
