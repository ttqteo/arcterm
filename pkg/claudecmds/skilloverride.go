// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package claudecmds

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/wavetermdev/waveterm/pkg/memhygiene"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// A skill has no command form in Claude Code: /skills keeps its state in the skillOverrides key of the project's local
// settings, and a running session picks up a write there within seconds. The mod cannot write settings files, so
// wavesrv writes them for the Agent rail's skill switches.

const (
	SkillScopeProject = "project"
	SkillScopeUser    = "user"

	skillOverridesKey  = "skillOverrides"
	skillOn            = "on"
	skillOff           = "off"
	settingsWriteTries = 5
)

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

// beforeSettingsWrite runs between an edit and the re-read that guards its write; a test races a write there.
var beforeSettingsWrite = func() {}

// CheckName refuses an empty name or one with a control character: such a name can't be a skill's or a server's, and
// a newline in one would end the command line it travels in.
func CheckName(what, name string) error {
	if name == "" {
		return fmt.Errorf("the %s name is empty", what)
	}
	if strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return fmt.Errorf("the %s name %q has a control character", what, name)
	}
	return nil
}

// SetSkillOverride turns skill on or off for the session working in cwd. The project scope writes the project's
// local settings explicitly, as /skills does, so a project "on" beats a user "off". The user scope writes "off" to
// the user settings, or removes the user entry for on (absent is on), and in both cases removes the project's local
// entry, so the session in cwd follows the user setting.
func SetSkillOverride(cwd, skill, scope string, on bool) error {
	if err := CheckName("skill", skill); err != nil {
		return err
	}
	if !filepath.IsAbs(cwd) {
		return fmt.Errorf("the working directory %q is not absolute", cwd)
	}
	if info, err := os.Stat(cwd); err != nil || !info.IsDir() {
		return fmt.Errorf("the working directory %s is not a directory", cwd)
	}
	local := filepath.Join(cwd, ".claude", "settings.local.json")
	switch scope {
	case SkillScopeProject:
		state := skillOff
		if on {
			state = skillOn
		}
		return editSkillOverride(local, skill, state)
	case SkillScopeUser:
		user, err := userSettingsPath()
		if err != nil {
			return err
		}
		state := skillOff
		if on {
			state = ""
		}
		if err := editSkillOverride(user, skill, state); err != nil {
			return err
		}
		return editSkillOverride(local, skill, "")
	default:
		return fmt.Errorf("the skill scope %q is neither %s nor %s", scope, SkillScopeProject, SkillScopeUser)
	}
}

// userSettingsPath is where Claude Code keeps the user settings; the agents Arc starts inherit wavesrv's environment.
func userSettingsPath() (string, error) {
	if d := os.Getenv("CLAUDE_CONFIG_DIR"); d != "" {
		return filepath.Join(d, "settings.json"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("finding the user settings: %w", err)
	}
	return filepath.Join(wavebase.ClaudeDir(home), "settings.json"), nil
}

// editSkillOverride sets skillOverrides[skill] to state in the settings file at path, or removes it when state is "".
// Claude rewrites these files itself, so the file is re-read just before the write and the edit redone when it
// changed, rather than writing over a concurrent change.
func editSkillOverride(path, skill, state string) error {
	for range settingsWriteTries {
		before, err := os.ReadFile(path)
		missing := errors.Is(err, fs.ErrNotExist)
		if err != nil && !missing {
			return fmt.Errorf("reading %s: %w", path, err)
		}
		if missing && state == "" {
			return nil
		}
		if missing {
			before = []byte("{}\n")
		}
		out, err := skillOverrideEdit(before, skill, state)
		if err != nil {
			return fmt.Errorf("setting %s.%s in %s: %w", skillOverridesKey, skill, path, err)
		}
		if !missing && bytes.Equal(out, before) {
			return nil
		}
		beforeSettingsWrite()
		now, err := os.ReadFile(path)
		nowMissing := errors.Is(err, fs.ErrNotExist)
		if err != nil && !nowMissing {
			return fmt.Errorf("reading %s: %w", path, err)
		}
		if nowMissing == missing && (missing || bytes.Equal(now, before)) {
			return memhygiene.WriteAtomic(path, out)
		}
	}
	return fmt.Errorf("%s kept changing while setting %s.%s; try again", path, skillOverridesKey, skill)
}

// skillOverrideEdit splices the one skill's entry into src, keeping every other byte, other skills' entries included.
func skillOverrideEdit(src []byte, skill, state string) ([]byte, error) {
	bom := bytes.HasPrefix(src, utf8BOM)
	body := bytes.TrimPrefix(src, utf8BOM)
	eol := "\n"
	if i := bytes.IndexByte(body, '\n'); i > 0 && body[i-1] == '\r' {
		eol = "\r\n"
	}
	start, end, found, err := memhygiene.MemberValue(body, skillOverridesKey)
	if err != nil {
		return nil, err
	}
	// strings always encode
	quotedSkill, _ := json.Marshal(skill)
	quotedState, _ := json.Marshal(state)
	var out []byte
	switch {
	case !found && state == "":
		return src, nil
	case !found:
		value := "{" + string(quotedSkill) + ": " + string(quotedState) + "}"
		if out, err = memhygiene.SetMember(body, skillOverridesKey, []byte(value), eol); err != nil {
			return nil, err
		}
	default:
		var inner []byte
		if state == "" {
			inner, err = memhygiene.RemoveMember(body[start:end], skill)
		} else {
			inner, err = memhygiene.SetMember(body[start:end], skill, quotedState, eol)
		}
		if err != nil {
			return nil, fmt.Errorf("%s is %w", skillOverridesKey, err)
		}
		out = append(append(append([]byte(nil), body[:start]...), inner...), body[end:]...)
	}
	if bom {
		out = append(append([]byte(nil), utf8BOM...), out...)
	}
	return out, nil
}
