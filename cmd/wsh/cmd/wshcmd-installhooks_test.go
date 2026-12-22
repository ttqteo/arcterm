// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/stablewsh"
)

const testWsh = `C:\a\bin\wsh-0.14.5-windows.x64.exe`

func TestManagedHooksSkillContext(t *testing.T) {
	var found []managedHook
	for _, mh := range managedHooks {
		if mh.Event == "PostToolUse" && mh.Matcher == "Skill" {
			found = append(found, mh)
		}
	}
	if len(found) != 1 {
		t.Fatalf("PostToolUse Skill hooks = %d, want 1", len(found))
	}
	if found[0].Args != "agent-hook --skill-context" || found[0].Async {
		t.Errorf("hook = %+v, want synchronous agent-hook --skill-context", found[0])
	}
}

// count managed command entries across all events in a merged config
func countManaged(t *testing.T, cfg map[string]any) int {
	t.Helper()
	n := 0
	hooks, _ := cfg["hooks"].(map[string]any)
	for _, groups := range hooks {
		gs, _ := groups.([]any)
		for _, g := range gs {
			gm, _ := g.(map[string]any)
			hs, _ := gm["hooks"].([]any)
			for _, h := range hs {
				hm, _ := h.(map[string]any)
				if c, _ := hm["command"].(string); isManagedCommand(c) {
					n++
				}
			}
		}
	}
	return n
}

func TestIsManagedCommand(t *testing.T) {
	skipUnlessWindows(t)
	cases := map[string]bool{
		`"C:\a\bin\wsh-0.14.5-windows.x64.exe" agent-hook`: true,
		`"C:\a\bin\wsh.exe" ask`:                           true,
		`"/usr/local/bin/wsh" ask --clear`:                 true,
		`wsh agent-hook`:                                   true,
		`"C:\a\bin\wsh.exe" agent-hook --skill-context`:    true,
		`"C:\a\bin\wsh.exe" agent-memory-hook`:             true,
		`"C:\a\bin\wsh.exe" ask --other`:                   false,
		`node /x/ask-hook.js`:                              false,
		`mytool agent-hook`:                                false,
		``:                                                 false,
	}
	for cmd, want := range cases {
		if got := isManagedCommand(cmd); got != want {
			t.Fatalf("isManagedCommand(%q) = %v, want %v", cmd, got, want)
		}
	}
}

func TestMergeAgentHooksEmpty(t *testing.T) {
	skipUnlessWindows(t)
	got := mergeAgentHooks(map[string]any{}, testWsh)
	if n := countManaged(t, got); n != len(managedHooks) {
		t.Fatalf("managed entries = %d, want %d", n, len(managedHooks))
	}
}

func TestMergeAgentHooksIdempotent(t *testing.T) {
	skipUnlessWindows(t)
	once := mergeAgentHooks(map[string]any{}, testWsh)
	twice := mergeAgentHooks(once, testWsh)
	if n := countManaged(t, twice); n != len(managedHooks) {
		t.Fatalf("managed entries after 2x = %d, want %d", n, len(managedHooks))
	}
}

func TestMergeAgentHooksPreservesUnrelated(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"theme": "dark",
		"env":   map[string]any{"FOO": "1"},
		"hooks": map[string]any{
			"PreToolUse": []any{
				map[string]any{
					"matcher": "Bash",
					"hooks":   []any{map[string]any{"type": "command", "command": "node /my/own/hook.js"}},
				},
			},
		},
	}
	got := mergeAgentHooks(existing, testWsh)
	if got["theme"] != "dark" {
		t.Fatal("theme not preserved")
	}
	if _, ok := got["env"].(map[string]any); !ok {
		t.Fatal("env not preserved")
	}
	// user's Bash hook must survive
	hooks := got["hooks"].(map[string]any)
	pre := hooks["PreToolUse"].([]any)
	foundUser := false
	for _, g := range pre {
		gm := g.(map[string]any)
		hs := gm["hooks"].([]any)
		for _, h := range hs {
			if h.(map[string]any)["command"] == "node /my/own/hook.js" {
				foundUser = true
			}
		}
	}
	if !foundUser {
		t.Fatal("user hook was clobbered")
	}
	if n := countManaged(t, got); n != len(managedHooks) {
		t.Fatalf("managed entries = %d, want %d", n, len(managedHooks))
	}
}

func TestMergeAgentHooksRefreshesStalePath(t *testing.T) {
	skipUnlessWindows(t)
	old := mergeAgentHooks(map[string]any{}, `C:\old\bin\wsh-0.14.4-windows.x64.exe`)
	refreshed := mergeAgentHooks(old, testWsh)
	if n := countManaged(t, refreshed); n != len(managedHooks) {
		t.Fatalf("managed entries = %d, want %d (stale not replaced)", n, len(managedHooks))
	}
	// no command should still reference the old path
	hooks := refreshed["hooks"].(map[string]any)
	for _, groups := range hooks {
		for _, g := range groups.([]any) {
			for _, h := range g.(map[string]any)["hooks"].([]any) {
				c := h.(map[string]any)["command"].(string)
				if strings_Contains(c, "0.14.4") {
					t.Fatalf("stale path still present: %q", c)
				}
			}
		}
	}
}

// tiny local helper so the test file needs no extra import
func strings_Contains(s, sub string) bool {
	return len(s) >= len(sub) && (func() bool {
		for i := 0; i+len(sub) <= len(s); i++ {
			if s[i:i+len(sub)] == sub {
				return true
			}
		}
		return false
	})()
}

func TestIsManagedStatusLine(t *testing.T) {
	skipUnlessWindows(t)
	cases := map[string]bool{
		`"C:\a\bin\wsh-0.14.5-windows.x64.exe" statusline --inner=YmFzaCB4`: true,
		`"/usr/local/bin/wsh" statusline --inner=`:                          true,
		`wsh statusline`:                        true,
		`bash /c/Users/x/statusline-command.sh`: false,
		`"C:\a\bin\wsh.exe" agent-hook`:         false,
		``:                                      false,
	}
	for cmd, want := range cases {
		if got := isManagedStatusLine(cmd); got != want {
			t.Fatalf("isManagedStatusLine(%q) = %v, want %v", cmd, got, want)
		}
	}
}

func TestMergeStatusLineWrapsUnmanaged(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"statusLine": map[string]any{"type": "command", "command": `bash /c/Users/x/sl.sh`},
	}
	got := mergeStatusLine(existing, testWsh)
	sl := got["statusLine"].(map[string]any)
	cmd := sl["command"].(string)
	if !isManagedStatusLine(cmd) {
		t.Fatalf("command not managed after wrap: %q", cmd)
	}
	if inner := recoverInner(cmd); inner != `bash /c/Users/x/sl.sh` {
		t.Fatalf("inner not preserved: %q", inner)
	}
	if sl["type"] != "command" {
		t.Fatal("type not set to command")
	}
}

func TestMergeStatusLineEmpty(t *testing.T) {
	skipUnlessWindows(t)
	got := mergeStatusLine(map[string]any{}, testWsh)
	sl := got["statusLine"].(map[string]any)
	cmd := sl["command"].(string)
	if !isManagedStatusLine(cmd) {
		t.Fatalf("command not managed: %q", cmd)
	}
	if inner := recoverInner(cmd); inner != "" {
		t.Fatalf("expected empty inner, got %q", inner)
	}
}

func TestMergeStatusLineIdempotentNoNest(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"statusLine": map[string]any{"type": "command", "command": `bash /c/Users/x/sl.sh`},
	}
	once := mergeStatusLine(existing, testWsh)
	twice := mergeStatusLine(once, testWsh)
	inner := recoverInner(twice["statusLine"].(map[string]any)["command"].(string))
	if inner != `bash /c/Users/x/sl.sh` {
		t.Fatalf("re-wrap nested or lost inner: %q", inner)
	}
}

func TestMergeStatusLineRefreshesPath(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"statusLine": map[string]any{"type": "command", "command": `bash /x/sl.sh`},
	}
	old := mergeStatusLine(existing, `C:\old\bin\wsh-0.14.4-windows.x64.exe`)
	refreshed := mergeStatusLine(old, testWsh)
	cmd := refreshed["statusLine"].(map[string]any)["command"].(string)
	if strings_Contains(cmd, "0.14.4") {
		t.Fatalf("stale path still present: %q", cmd)
	}
	if inner := recoverInner(cmd); inner != `bash /x/sl.sh` {
		t.Fatalf("inner lost on refresh: %q", inner)
	}
}

func TestMergeStatusLinePreservesOtherKeys(t *testing.T) {
	existing := map[string]any{"theme": "dark", "statusLine": map[string]any{"command": `bash /x.sh`}}
	got := mergeStatusLine(existing, testWsh)
	if got["theme"] != "dark" {
		t.Fatal("theme not preserved")
	}
}

func TestConfigIsHealthy(t *testing.T) {
	skipUnlessWindows(t)
	full := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeStatusLine(mergeAgentHooks(map[string]any{}, testWsh), testWsh), testModDir))

	stable := `C:\Users\u\.arc\bin\wsh.exe`

	// all managed present, all naming the path this install writes -> healthy
	if !configIsHealthy(full, testWsh, []string{testModDir}, false) {
		t.Fatal("full config naming the wanted wsh should be healthy")
	}
	// naming any other binary -> not healthy, so a versioned build path migrates to the stable copy
	if configIsHealthy(full, stable, []string{testModDir}, false) {
		t.Fatal("full config naming a different wsh should NOT be healthy")
	}
	// empty config -> not healthy
	if configIsHealthy(map[string]any{}, testWsh, []string{testModDir}, false) {
		t.Fatal("empty config should NOT be healthy")
	}
	// hooks present but statusLine absent -> not healthy
	hooksOnly := mergeAgentHooks(map[string]any{}, testWsh)
	if configIsHealthy(hooksOnly, testWsh, []string{testModDir}, false) {
		t.Fatal("config missing managed statusLine should NOT be healthy")
	}
	// hooks repointed but statusLine still naming the old build -> not healthy
	staleStatusLine := mergeClaudePluginDirs(mergeStatusLine(mergeAgentHooks(map[string]any{}, stable), testWsh), testModDir)
	if configIsHealthy(staleStatusLine, stable, []string{testModDir}, false) {
		t.Fatal("config whose statusLine names a different wsh should NOT be healthy")
	}
}

func TestJsonStringEscapesBackslashes(t *testing.T) {
	got := jsonString(`C:\Users\u\bin\wsh.exe`)
	if !strings.Contains(got, `\\`) {
		t.Fatalf("expected escaped backslashes in %q", got)
	}
}

func TestInstallOpencodePlugin_writesSubstitutedPlugin(t *testing.T) {
	origLookPath := opencodeLookPath
	opencodeLookPath = func(string) (string, error) { return "opencode", nil }
	defer func() { opencodeLookPath = origLookPath }()

	home := t.TempDir()
	if err := installOpencodePlugin(home, testWsh); err != nil {
		t.Fatalf("installOpencodePlugin error: %v", err)
	}
	path := filepath.Join(home, ".config", "opencode", "plugins", "waveterm-status.js")
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading installed plugin: %v", err)
	}
	if strings.Contains(string(b), "__WSH_PATH__") {
		t.Fatalf("placeholder not substituted:\n%s", string(b))
	}
	if !strings.Contains(string(b), `"agent-hook"`) {
		t.Fatalf("installed plugin missing the agent-hook invocation:\n%s", string(b))
	}
	wantDeclaration := "const WSH = " + jsonString(testWsh) + ";"
	if !strings.Contains(string(b), wantDeclaration) {
		t.Fatalf("installed plugin has invalid WSH declaration, want %q:\n%s", wantDeclaration, string(b))
	}
}

func TestInstallOpencodePlugin_skipsWhenOpencodeMissing(t *testing.T) {
	origLookPath := opencodeLookPath
	opencodeLookPath = func(string) (string, error) { return "", os.ErrNotExist }
	defer func() { opencodeLookPath = origLookPath }()

	home := t.TempDir()
	if err := installOpencodePlugin(home, testWsh); err != nil {
		t.Fatalf("missing opencode must not error, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(home, ".config", "opencode", "plugins", "waveterm-status.js")); !os.IsNotExist(err) {
		t.Fatalf("plugin should not be written when opencode is absent")
	}
}

// fakeWshPath is the wsh executable path the pi extension tests hand the installer to embed.
func fakeWshPath(t *testing.T) string {
	t.Helper()
	return testWsh
}

func piExtensionPath(home string) string {
	return filepath.Join(home, ".pi", "agent", "extensions", "waveterm-status.ts")
}

func stubPiLookPath(t *testing.T) {
	t.Helper()
	orig := piLookPath
	piLookPath = func(string) (string, error) { return "pi", nil }
	t.Cleanup(func() { piLookPath = orig })
}

func TestInstallPiStatusExtension_writesSubstitutedExtension(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	if err := installPiStatusExtension(home, fakeWshPath(t)); err != nil {
		t.Fatalf("installPiStatusExtension error: %v", err)
	}
	path := piExtensionPath(home)
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading installed extension: %v", err)
	}
	if strings.Contains(string(body), `registerWavetermStatus(pi, "__WSH_PATH__")`) {
		t.Fatalf("placeholder not substituted in emitted call:\n%s", string(body))
	}
	if !strings.Contains(string(body), jsonString(fakeWshPath(t))) {
		t.Fatalf("installed extension missing the wsh path %s:\n%s", jsonString(fakeWshPath(t)), string(body))
	}
	if !strings.Contains(string(body), "registerWavetermStatus(pi, "+jsonString(fakeWshPath(t))+")") {
		t.Fatalf("installed extension has malformed registerWavetermStatus call:\n%s", string(body))
	}
}

func TestInstallPiStatusExtension_skipsWhenPiMissing(t *testing.T) {
	orig := piLookPath
	piLookPath = func(string) (string, error) { return "", os.ErrNotExist }
	defer func() { piLookPath = orig }()

	home := t.TempDir()
	if err := installPiStatusExtension(home, fakeWshPath(t)); err != nil {
		t.Fatalf("missing pi must not error, got %v", err)
	}
	if _, err := os.Stat(piExtensionPath(home)); !os.IsNotExist(err) {
		t.Fatalf("extension should not be written when pi is absent")
	}
}

func TestInstallPiStatusExtension_equalBytesPreserveMtime(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	if err := installPiStatusExtension(home, fakeWshPath(t)); err != nil {
		t.Fatalf("installPiStatusExtension error: %v", err)
	}
	path := piExtensionPath(home)
	info1, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat after first install: %v", err)
	}
	time.Sleep(20 * time.Millisecond)
	if err := installPiStatusExtension(home, fakeWshPath(t)); err != nil {
		t.Fatalf("installPiStatusExtension error: %v", err)
	}
	info2, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat after second install: %v", err)
	}
	if !info2.ModTime().Equal(info1.ModTime()) {
		t.Fatalf("mtime changed on no-op reinstall: %v -> %v", info1.ModTime(), info2.ModTime())
	}
}

func TestInstallPiStatusExtension_rewritesChangedPath(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("creating extension dir: %v", err)
	}
	path := filepath.Join(dir, "waveterm-status.ts")
	stale := strings.ReplaceAll(piStatusExtensionTemplate, `"__WSH_PATH__"`, jsonString(`C:\old\bin\wsh-0.14.4-windows.x64.exe`))
	if err := os.WriteFile(path, []byte(stale), 0o644); err != nil {
		t.Fatalf("seeding stale extension: %v", err)
	}

	if err := installPiStatusExtension(home, fakeWshPath(t)); err != nil {
		t.Fatalf("installPiStatusExtension error: %v", err)
	}
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading rewritten extension: %v", err)
	}
	if strings.Contains(string(body), "0.14.4") {
		t.Fatalf("stale wsh path still present after reinstall:\n%s", string(body))
	}
	if !strings.Contains(string(body), jsonString(fakeWshPath(t))) {
		t.Fatalf("new wsh path not written:\n%s", string(body))
	}
}

func piMemoryExtensionPath(home string) string {
	return filepath.Join(home, ".pi", "agent", "extensions", "waveterm-memory.ts")
}

// pi auto-loads every file in its extensions dir, so an extension left behind from an older arcterm keeps
// registering tools that shell out to `wsh memory`, a subcommand that no longer exists. The install
// has to remove it, the same way a stale hook is pruned from settings.json.
func TestRemoveStalePiMemoryExtension_deletesIt(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("creating extension dir: %v", err)
	}
	if err := os.WriteFile(piMemoryExtensionPath(home), []byte("export default () => {}"), 0o644); err != nil {
		t.Fatalf("seeding stale extension: %v", err)
	}
	if err := removeStalePiMemoryExtension(home); err != nil {
		t.Fatalf("removeStalePiMemoryExtension error: %v", err)
	}
	if _, err := os.Stat(piMemoryExtensionPath(home)); !os.IsNotExist(err) {
		t.Fatal("stale pi memory extension survived the install")
	}
}

func TestRemoveStalePiMemoryExtension_absentIsNotAnError(t *testing.T) {
	stubPiLookPath(t)
	if err := removeStalePiMemoryExtension(t.TempDir()); err != nil {
		t.Fatalf("a missing extension must not error, got %v", err)
	}
}

func TestInstallPiSimplifyGateExtension_writesBothFiles(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	if err := installPiSimplifyGateExtension(home); err != nil {
		t.Fatalf("installPiSimplifyGateExtension error: %v", err)
	}
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	for name, want := range map[string]string{
		"waveterm-simplify-gate.ts":      piSimplifyGateExtensionTemplate,
		"waveterm-simplify-gate-core.ts": piSimplifyGateCoreExtensionTemplate,
	} {
		path := filepath.Join(dir, name)
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("reading installed %s: %v", name, err)
		}
		if string(body) != want {
			t.Fatalf("%s content differs from the authored template", name)
		}
	}
}

// pi auto-loads every file in ~/.pi/agent/extensions/ and requires each to export a factory
// function. A dependency module (a *-core.ts) that omits the no-op default export loads fine as
// TS but crashes the whole extensions dir at pi boot. Guard every template that lands there.
func TestPiExtensionTemplatesExportAFactory(t *testing.T) {
	templates := map[string]string{
		"waveterm-status.ts":             piStatusExtensionTemplate,
		"waveterm-tools.ts":              piToolsExtensionTemplate,
		"waveterm-tools-core.ts":         piToolsCoreExtensionTemplate,
		"waveterm-ask.ts":                piAskExtensionTemplate,
		"waveterm-ask-core.ts":           piAskCoreExtensionTemplate,
		"waveterm-prose-core.ts":         piProseCoreExtensionTemplate,
		"waveterm-simplify-gate.ts":      piSimplifyGateExtensionTemplate,
		"waveterm-simplify-gate-core.ts": piSimplifyGateCoreExtensionTemplate,
	}
	for name, src := range templates {
		if !strings.Contains(src, "export default") {
			t.Errorf("%s: pi extensions must export a default factory function (add a no-op for -core dependency modules)", name)
		}
	}
}

func TestInstallPiSimplifyGateExtension_skipsWhenPiMissing(t *testing.T) {
	orig := piLookPath
	piLookPath = func(string) (string, error) { return "", os.ErrNotExist }
	defer func() { piLookPath = orig }()

	home := t.TempDir()
	if err := installPiSimplifyGateExtension(home); err != nil {
		t.Fatalf("missing pi must not error, got %v", err)
	}
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if _, err := os.Stat(filepath.Join(dir, "waveterm-simplify-gate.ts")); !os.IsNotExist(err) {
		t.Fatalf("extension should not be written when pi is absent")
	}
}

func TestInstallPiSimplifyGateExtension_equalBytesPreserveMtime(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	if err := installPiSimplifyGateExtension(home); err != nil {
		t.Fatalf("installPiSimplifyGateExtension error: %v", err)
	}
	path := filepath.Join(home, ".pi", "agent", "extensions", "waveterm-simplify-gate.ts")
	info1, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat after first install: %v", err)
	}
	time.Sleep(20 * time.Millisecond)
	if err := installPiSimplifyGateExtension(home); err != nil {
		t.Fatalf("installPiSimplifyGateExtension error: %v", err)
	}
	info2, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat after second install: %v", err)
	}
	if !info2.ModTime().Equal(info1.ModTime()) {
		t.Fatalf("mtime changed on no-op reinstall: %v -> %v", info1.ModTime(), info2.ModTime())
	}
}

func TestInstallPiTheme(t *testing.T) {
	stubPiLookPath(t)

	home := t.TempDir()
	if err := installPiTheme(home); err != nil {
		t.Fatalf("install: %v", err)
	}
	path := filepath.Join(home, ".pi", "agent", "themes", "arc.json")
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("theme not written: %v", err)
	}
	var theme map[string]any
	if err := json.Unmarshal(b, &theme); err != nil {
		t.Fatalf("theme not valid json: %v", err)
	}
	if theme["name"] != "arc" {
		t.Fatalf("theme name = %v, want arc", theme["name"])
	}
	// idempotent: second run rewrites nothing and reports no error
	if err := installPiTheme(home); err != nil {
		t.Fatalf("reinstall: %v", err)
	}
}

func TestMergePiSettingsDefaultsReplacesLegacyArcPackage(t *testing.T) {
	home := t.TempDir()
	settingsPath := filepath.Join(home, ".pi", "agent", "settings.json")
	os.MkdirAll(filepath.Dir(settingsPath), 0o755)
	os.WriteFile(settingsPath, []byte(`{"theme": "arc", "packages": ["git:github.com/kaeltran16/waveterm", "npm:pi-tasks"]}`), 0o644)

	installed, _, err := mergePiSettingsDefaults(home)
	if err != nil {
		t.Fatalf("merge: %v", err)
	}
	if len(installed) != 1 || installed[0] != "packages" {
		t.Fatalf("installed = %v, want [packages]", installed)
	}
	got, _ := os.ReadFile(settingsPath)
	var s struct {
		Packages []string `json:"packages"`
	}
	if err := json.Unmarshal(got, &s); err != nil {
		t.Fatalf("parse settings: %v", err)
	}
	if len(s.Packages) != 2 || s.Packages[0] != "npm:pi-tasks" || s.Packages[1] != arcPackageEntry {
		t.Fatalf("packages = %v, want [npm:pi-tasks %s]", s.Packages, arcPackageEntry)
	}

	if installed2, _, _ := mergePiSettingsDefaults(home); len(installed2) != 0 {
		t.Fatalf("second run installed %v, want nothing", installed2)
	}
}

func TestMergePiSettingsDefaults(t *testing.T) {
	home := t.TempDir()
	settingsPath := filepath.Join(home, ".pi", "agent", "settings.json")
	os.MkdirAll(filepath.Dir(settingsPath), 0o755)
	// pre-existing user config: theme already set, packages carry a user entry but not arc's,
	// defaultProvider preserved.
	os.WriteFile(settingsPath, []byte(`{"theme": "cc-dark", "packages": ["npm:pi-tasks"], "defaultProvider": "opencode-go"}`), 0o644)

	installed, skipped, err := mergePiSettingsDefaults(home)
	if err != nil {
		t.Fatalf("merge: %v", err)
	}
	if len(skipped) != 1 || skipped[0] != "theme" {
		t.Fatalf("skipped = %v, want [theme] (packages gets the arc entry appended)", skipped)
	}
	if len(installed) != 1 || installed[0] != "packages" {
		t.Fatalf("installed = %v, want [packages]", installed)
	}
	got, err := os.ReadFile(settingsPath)
	if err != nil {
		t.Fatalf("read settings: %v", err)
	}
	var s struct {
		Theme           string   `json:"theme"`
		DefaultProvider string   `json:"defaultProvider"`
		Packages        []string `json:"packages"`
	}
	if err := json.Unmarshal(got, &s); err != nil {
		t.Fatalf("parse settings: %v", err)
	}
	if s.Theme != "cc-dark" {
		t.Fatalf("theme clobbered: %v", s.Theme)
	}
	if s.DefaultProvider != "opencode-go" {
		t.Fatalf("defaultProvider clobbered: %v", s.DefaultProvider)
	}
	// user entry preserved; arc entry appended once
	if len(s.Packages) != 2 || s.Packages[0] != "npm:pi-tasks" || s.Packages[1] != arcPackageEntry {
		t.Fatalf("packages = %v, want [npm:pi-tasks %s]", s.Packages, arcPackageEntry)
	}

	// second run is a full no-op: theme and packages are now both present
	installed2, skipped2, err := mergePiSettingsDefaults(home)
	if err != nil {
		t.Fatalf("re-merge: %v", err)
	}
	if len(installed2) != 0 {
		t.Fatalf("second run installed %v, want nothing", installed2)
	}
	if len(skipped2) != 2 {
		t.Fatalf("second run skipped = %v, want [theme packages]", skipped2)
	}
}

func TestInstallPiKeybindingsOnlyWhenAbsent(t *testing.T) {
	home := t.TempDir()
	installed, err := installPiKeybindings(home)
	if err != nil {
		t.Fatalf("install: %v", err)
	}
	if !installed {
		t.Fatal("expected keybindings installed on empty home")
	}
	path := filepath.Join(home, ".pi", "agent", "keybindings.json")
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("keybindings not written: %v", err)
	}
	if !strings.Contains(string(got), "tui.altScreen.top") {
		t.Fatalf("keybindings missing alt-screen entry: %s", got)
	}
	// existing user file is never overwritten
	userFile := `{"tui.editor.historyPrevious": "ctrl+up"}`
	os.WriteFile(path, []byte(userFile), 0o644)
	installed, err = installPiKeybindings(home)
	if err != nil {
		t.Fatalf("second install: %v", err)
	}
	if installed {
		t.Fatal("keybindings rewritten over existing user file")
	}
	got, _ = os.ReadFile(path)
	if string(got) != userFile {
		t.Fatalf("user keybindings clobbered: %s", got)
	}
}

// The memory subcommands are gone, but a settings.json written by an older arcterm still names them. Each
// removed form has to stay recognized as arcterm's, or the hook it wrote is never identified and so never
// pruned — it would keep firing a subcommand wsh no longer has.
func TestRemovedMemoryHooksAreStillRecognized(t *testing.T) {
	skipUnlessWindows(t)
	for _, mh := range managedHooks {
		if strings.HasPrefix(mh.Args, "agent-memory-") {
			t.Fatalf("memory hook still registered: %+v", mh)
		}
	}
	for _, c := range []string{
		`"C:\bin\wsh-0.14.5-windows.x64.exe" agent-memory-hook`,
		`"C:\bin\wsh-0.14.5-windows.x64.exe" agent-memory-project`,
		`"C:\bin\wsh-0.14.5-windows.x64.exe" agent-memory-project --inject`,
	} {
		if !isManagedCommand(c) {
			t.Fatalf("%q not recognized as arcterm-managed; the stale hook would survive every reinstall", c)
		}
	}
}

// SessionEnd once left managedHooks entirely when agent-memory-hook was removed, so a merge that only
// walked the events arcterm manages now would never revisit the stale group sitting under it. SubagentStart
// stands in for any event arcterm does not manage.
func TestMergePrunesHooksUnderNoLongerManagedEvents(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"hooks": map[string]any{
			"SubagentStart": []any{
				map[string]any{
					"hooks": []any{
						map[string]any{"type": "command", "command": `"C:\old\wsh.exe" agent-memory-hook`},
					},
				},
			},
		},
	}
	if configIsHealthy(existing, testWsh, []string{testModDir}, false) {
		t.Fatal("a config carrying a stale managed hook must not be reported healthy, or it is never rewritten")
	}
	merged := mergeAgentHooks(existing, testWsh)
	hooks, _ := merged["hooks"].(map[string]any)
	if _, present := hooks["SubagentStart"]; present {
		t.Fatalf("stale SubagentStart group survived the merge: %v", hooks["SubagentStart"])
	}
	if n := countManaged(t, merged); n != len(managedHooks) {
		t.Fatalf("managed entries = %d, want %d", n, len(managedHooks))
	}
}

// An unrelated hook under an event arcterm does not manage must survive the wider scan untouched.
func TestMergeKeepsForeignHooksUnderUnmanagedEvents(t *testing.T) {
	foreign := map[string]any{
		"hooks": []any{map[string]any{"type": "command", "command": "node /x/notify.js"}},
	}
	existing := map[string]any{"hooks": map[string]any{"SubagentStart": []any{foreign}}}
	merged := mergeAgentHooks(existing, testWsh)
	hooks, _ := merged["hooks"].(map[string]any)
	groups, _ := hooks["SubagentStart"].([]any)
	if len(groups) != 1 {
		t.Fatalf("SubagentStart groups = %d, want the one foreign hook kept", len(groups))
	}
}

// the permission report only reports the prompt (it decides nothing), so it runs in the background
func TestManagedHooksPermissionRequestAsync(t *testing.T) {
	var found []managedHook
	for _, mh := range managedHooks {
		if mh.Event == "PermissionRequest" {
			found = append(found, mh)
		}
	}
	want := managedHook{Event: "PermissionRequest", Args: "agent-hook", Timeout: 10, Async: true}
	if len(found) != 1 || found[0] != want {
		t.Fatalf("PermissionRequest hooks = %+v, want exactly %+v", found, want)
	}
	if !managedHookAsync("PermissionRequest", "", "agent-hook") {
		t.Fatal("managedHookAsync does not report the PermissionRequest hook as async")
	}
	// a path this OS reads as one: on a Mac testWsh's backslashes are no separators, so the second merge would not
	// know its own hook
	wsh := testWsh
	if runtime.GOOS != "windows" {
		wsh = "/h/.arc/bin/wsh"
	}
	merged := mergeAgentHooks(map[string]any{}, wsh)
	groups, _ := merged["hooks"].(map[string]any)["PermissionRequest"].([]any)
	if len(groups) != 1 {
		t.Fatalf("PermissionRequest groups written = %d, want 1", len(groups))
	}
	hook := groups[0].(map[string]any)["hooks"].([]any)[0].(map[string]any)
	if async, _ := hook["async"].(bool); !async {
		t.Fatalf("the written PermissionRequest hook is not async: %v", hook)
	}
	if !strings.HasSuffix(hook["command"].(string), " agent-hook") {
		t.Fatalf("the written PermissionRequest command = %v", hook["command"])
	}
	// and a second merge does not stack a copy
	again := mergeAgentHooks(merged, wsh)
	if n := len(again["hooks"].(map[string]any)["PermissionRequest"].([]any)); n != 1 {
		t.Fatalf("PermissionRequest groups after two merges = %d, want 1", n)
	}
}

func TestCompactionHooksAreManaged(t *testing.T) {
	skipUnlessWindows(t)
	for _, want := range []managedHook{
		{Event: "PreCompact", Args: "agent-hook", Timeout: 10},
		{Event: "SessionStart", Matcher: "compact", Args: "agent-hook", Timeout: 10},
		{Event: "SessionStart", Matcher: "compact", Args: "jarvis dag rules --inject", Timeout: 15},
		{Event: "SessionStart", Matcher: "compact", Args: "effort reground --inject", Timeout: 15},
		{Event: "SessionStart", Matcher: "compact", Args: "pair context --inject", Timeout: 10},
		{Event: "SessionStart", Matcher: "clear", Args: "agent-hook", Timeout: 10},
		{Event: "SessionStart", Matcher: "resume", Args: "agent-hook", Timeout: 10},
		{Event: "SessionStart", Matcher: "startup", Args: "agent-hook", Timeout: 10},
		// the end of a session is the only report that it exited to its shell
		{Event: "SessionEnd", Args: "agent-hook", Timeout: 10},
	} {
		found := false
		for _, mh := range managedHooks {
			if mh == want {
				found = true
			}
		}
		if !found {
			t.Fatalf("managed hooks missing %+v", want)
		}
	}
	// a command wsh does not recognize is never replaced, so every re-run would add another copy
	if !isManagedCommand(`"C:\bin\wsh-0.14.10-windows.x64.exe" jarvis dag rules --inject`) {
		t.Fatal("the rules hook command is not recognized as arcterm-managed")
	}
	// the conductor's re-ground hook is ours too, or every re-run would add another copy
	if !isManagedCommand(`"C:\bin\wsh-0.14.10-windows.x64.exe" effort reground --inject`) {
		t.Fatal("the conductor re-ground hook command is not recognized as arcterm-managed")
	}
	merged := mergeAgentHooks(mergeAgentHooks(map[string]any{}, testWsh), testWsh)
	groups, _ := merged["hooks"].(map[string]any)["SessionStart"].([]any)
	if len(groups) != 7 {
		t.Fatalf("SessionStart groups after two merges = %d, want the compact idle, rules, re-ground, pair context, clear, resume and startup hooks", len(groups))
	}
}

// claude fires SessionEnd while it tears down, and a headless claude kills an async hook still running then: the
// report that the session exited to its shell must be synchronous, and one copy of it must survive every re-run
func TestSessionEndHookIsManagedOnceAndSynchronous(t *testing.T) {
	var found []managedHook
	for _, mh := range managedHooks {
		if mh.Event == "SessionEnd" {
			found = append(found, mh)
		}
	}
	want := managedHook{Event: "SessionEnd", Args: "agent-hook", Timeout: 10}
	if len(found) != 1 || found[0] != want {
		t.Fatalf("SessionEnd hooks = %+v, want exactly %+v", found, want)
	}
	if managedHookAsync("SessionEnd", "", "agent-hook") {
		t.Fatal("managedHookAsync reports the SessionEnd hook as async")
	}
	// a path this OS reads as one: on a Mac testWsh's backslashes are no separators, so the second merge would not
	// know its own hook
	wsh := testWsh
	if runtime.GOOS != "windows" {
		wsh = "/h/.arc/bin/wsh"
	}
	merged := mergeAgentHooks(mergeAgentHooks(map[string]any{}, wsh), wsh)
	groups, _ := merged["hooks"].(map[string]any)["SessionEnd"].([]any)
	if len(groups) != 1 {
		t.Fatalf("SessionEnd groups after two merges = %d, want 1", len(groups))
	}
	hook := groups[0].(map[string]any)["hooks"].([]any)[0].(map[string]any)
	if _, async := hook["async"]; async {
		t.Fatalf("the written SessionEnd hook is async: %v", hook)
	}
	if !strings.HasSuffix(hook["command"].(string), " agent-hook") {
		t.Fatalf("the written SessionEnd command = %v", hook["command"])
	}
}

func writeTestFile(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("creating %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
		t.Fatalf("writing %s: %v", path, err)
	}
}

func TestResolveHookWsh_namesTheStableCopy(t *testing.T) {
	dir := t.TempDir()
	home := filepath.Join(dir, "home")
	exe := filepath.Join(dir, "wsh-0.14.11-windows.x64.exe")
	writeTestFile(t, exe, "build 11")

	if got := resolveHookWsh(exe, home); got != stablewsh.Path(home) {
		t.Fatalf("resolveHookWsh = %q, want the stable copy %q", got, stablewsh.Path(home))
	}
}

func TestResolveHookWsh_fallsBackWhenTheCopyCannotBeRefreshed(t *testing.T) {
	dir := t.TempDir()
	home := filepath.Join(dir, "home")
	unreadable := filepath.Join(dir, "gone.exe")

	// no copy yet: the running binary is the only thing left to name
	if got := resolveHookWsh(unreadable, home); got != unreadable {
		t.Fatalf("with no stable copy, resolveHookWsh = %q, want the running binary %q", got, unreadable)
	}
	// an existing copy beats a failed refresh: stale but runnable
	writeTestFile(t, stablewsh.Path(home), "build 10")
	if got := resolveHookWsh(unreadable, home); got != stablewsh.Path(home) {
		t.Fatalf("with a stable copy, resolveHookWsh = %q, want %q", got, stablewsh.Path(home))
	}
}

const testModDir = `C:\Users\u\.arc\claude-mod`

func pluginDirsOf(t *testing.T, cfg map[string]any) []string {
	t.Helper()
	env, _ := cfg["env"].(map[string]any)
	cur, _ := env[claudePluginDirsVar].(string)
	return filepath.SplitList(cur)
}

func TestMergeClaudePluginDirs_empty(t *testing.T) {
	skipUnlessWindows(t)
	got := pluginDirsOf(t, mergeClaudePluginDirs(map[string]any{}, testModDir))
	if len(got) != 1 || got[0] != testModDir {
		t.Fatalf("plugin dirs = %v, want [%s]", got, testModDir)
	}
}

func TestMergeClaudePluginDirs_keepsUserEntriesAndOtherEnv(t *testing.T) {
	skipUnlessWindows(t)
	user := `C:\mods\a` + string(os.PathListSeparator) + `C:\mods\b`
	existing := map[string]any{"env": map[string]any{claudePluginDirsVar: user, "FOO": "bar"}}
	merged := mergeClaudePluginDirs(existing, testModDir)
	got := pluginDirsOf(t, merged)
	want := []string{`C:\mods\a`, `C:\mods\b`, testModDir}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("plugin dirs = %v, want %v", got, want)
	}
	if merged["env"].(map[string]any)["FOO"] != "bar" {
		t.Fatal("unrelated env var not preserved")
	}
	if existing["env"].(map[string]any)[claudePluginDirsVar] != user {
		t.Fatal("caller's map was mutated")
	}
}

func TestMergeClaudePluginDirs_idempotentAndNeverDuplicated(t *testing.T) {
	skipUnlessWindows(t)
	sep := string(os.PathListSeparator)
	existing := map[string]any{"env": map[string]any{claudePluginDirsVar: testModDir + sep + `C:\mods\a`}}
	once := mergeClaudePluginDirs(existing, testModDir)
	twice := mergeClaudePluginDirs(once, testModDir)
	got := pluginDirsOf(t, twice)
	want := []string{`C:\mods\a`, testModDir}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("plugin dirs = %v, want %v", got, want)
	}
}

func TestConfigIsHealthy_requiresThePluginDirsEntry(t *testing.T) {
	skipUnlessWindows(t)
	withoutDirs := mergeStatusLine(mergeAgentHooks(map[string]any{}, testWsh), testWsh)
	if configIsHealthy(withoutDirs, testWsh, []string{testModDir}, false) {
		t.Fatal("a config without the mod's plugin dir must not be healthy, or an upgrade never writes it")
	}
	if !configIsHealthy(mergeClaudeCleanupPeriod(mergeClaudePluginDirs(withoutDirs, testModDir)), testWsh, []string{testModDir}, false) {
		t.Fatal("a config with hooks, statusLine and plugin dir should be healthy")
	}
}

func TestInstallClaudeMod_writesTheModWithTheWshPath(t *testing.T) {
	home := t.TempDir()
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatalf("installClaudeMod: %v", err)
	}
	dir := claudeModDirs(home)[0]
	for _, rel := range []string{".claude-plugin/plugin.json", "hooks/hooks.json", "hooks/register.ts", "hooks/usage-core.ts"} {
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(rel))); err != nil {
			t.Fatalf("%s not installed: %v", rel, err)
		}
	}
	body, err := os.ReadFile(filepath.Join(dir, "hooks", "register.ts"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "__WSH_PATH__") {
		t.Fatalf("placeholder not substituted:\n%s", body)
	}
	if !strings.Contains(string(body), "const WSH = "+jsonString(fakeWshPath(t))+";") {
		t.Fatalf("register.ts does not name the wsh path %s:\n%s", jsonString(fakeWshPath(t)), body)
	}
	viewDir := claudeModDirs(home)[1]
	for _, rel := range []string{".claude-plugin/plugin.json", "hooks/hooks.json", "hooks/register.ts", "hooks/wake-core.ts", "hooks/wake-row.tsx"} {
		if _, err := os.Stat(filepath.Join(viewDir, filepath.FromSlash(rel))); err != nil {
			t.Fatalf("view mod's %s not installed: %v", rel, err)
		}
	}
	for _, d := range []string{dir, viewDir} {
		_ = filepath.WalkDir(d, func(p string, e os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			rel := filepath.ToSlash(strings.TrimPrefix(p, d+string(filepath.Separator)))
			if strings.HasSuffix(p, ".test.ts") || strings.HasPrefix(rel, "testdata") || strings.HasPrefix(rel, ".claude-plugin/types") {
				t.Fatalf("a test, fixture or engine-written type was installed: %s", p)
			}
			return nil
		})
	}
}

// skim was shipped until 1.19.26: an upgrade must unlist its folder, or every claude launch keeps loading it
func TestInstallClaudeSettings_unlistsARetiredMod(t *testing.T) {
	home := t.TempDir()
	settings := filepath.Join(home, "settings.json")
	wsh := filepath.Join(home, ".arc", "bin", "wsh")
	modDirs, retired := claudeModDirs(home), retiredClaudeModDirs(home)
	own := filepath.Join(home, "mods", "own")
	listed := append(append([]string{own}, modDirs...), retired...)
	old := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeAgentHooks(map[string]any{}, wsh), listed...))
	body, err := json.Marshal(old)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(settings, body, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installClaudeSettings(settings, wsh, modDirs, retired); err != nil {
		t.Fatal(err)
	}
	body, err = os.ReadFile(settings)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]any{}
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatal(err)
	}
	want := append([]string{own}, modDirs...)
	if dirs := pluginDirsOf(t, got); strings.Join(dirs, "|") != strings.Join(want, "|") {
		t.Fatalf("plugin dirs = %v, want %v", dirs, want)
	}
}

func TestRemoveRetiredClaudeMods_onlyWhatArctermInstalled(t *testing.T) {
	home := t.TempDir()
	dir := retiredClaudeModDirs(home)[0]
	if err := removeRetiredClaudeMods(home); err != nil {
		t.Fatalf("no folder to remove: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "hooks"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := removeRetiredClaudeMods(home); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); err != nil {
		t.Fatalf("a folder without arcterm's manifest was removed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, claudeModManifest), []byte("hooks/register.ts\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := removeRetiredClaudeMods(home); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("the retired mod's folder is still there: %v", err)
	}
}

func TestConfigIsHealthy_requiresEveryModsPluginDir(t *testing.T) {
	skipUnlessWindows(t)
	viewDir := `C:\Users\u\.arc\claude-view-mod`
	base := mergeStatusLine(mergeAgentHooks(map[string]any{}, testWsh), testWsh)
	both := []string{testModDir, viewDir}
	if configIsHealthy(mergeClaudePluginDirs(base, testModDir), testWsh, both, false) {
		t.Fatal("a config listing one of two mods must not be healthy, or an upgrade never adds the second")
	}
	merged := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeClaudePluginDirs(base, testModDir), both...))
	if !configIsHealthy(merged, testWsh, both, false) {
		t.Fatal("a config listing both mods should be healthy")
	}
	if got := pluginDirsOf(t, merged); strings.Join(got, "|") != strings.Join(both, "|") {
		t.Fatalf("plugin dirs = %v, want %v", got, both)
	}
}

func TestInstallClaudeMod_equalBytesPreserveMtime(t *testing.T) {
	home := t.TempDir()
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	paths := []string{
		filepath.Join(claudeModDirs(home)[0], "hooks", "register.ts"),
		filepath.Join(claudeModDirs(home)[0], claudeModManifest),
	}
	var before []time.Time
	for _, path := range paths {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		before = append(before, info.ModTime())
	}
	time.Sleep(20 * time.Millisecond)
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	for i, path := range paths {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if !info.ModTime().Equal(before[i]) {
			t.Fatalf("an unchanged %s was rewritten (reloads every running claude session): %v -> %v", path, before[i], info.ModTime())
		}
	}
}

// writes rel under dir, creating its folders
func writeModFile(t *testing.T, dir, rel string) string {
	t.Helper()
	path := filepath.Join(dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func assertExists(t *testing.T, path string, want bool) {
	t.Helper()
	_, err := os.Stat(path)
	if got := err == nil; got != want {
		t.Fatalf("%s exists = %v, want %v (err %v)", path, got, want, err)
	}
}

// claude writes its own files into a mod folder; only what an Arc install wrote may go
func claudeGeneratedFiles(t *testing.T, dir string) []string {
	return []string{
		writeModFile(t, dir, ".claude-plugin/types/claude-code/index.d.ts"),
		writeModFile(t, dir, ".claude-plugin/types/.gitignore"),
		writeModFile(t, dir, "tsconfig.json"),
	}
}

func TestInstallClaudeMod_removesWhatAnEarlierInstallWroteAndNoLongerShips(t *testing.T) {
	home := t.TempDir()
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	dir := claudeModDirs(home)[0]
	dropped := writeModFile(t, dir, "hooks/dropped.ts")
	manifest := filepath.Join(dir, claudeModManifest)
	body, err := os.ReadFile(manifest)
	if err != nil {
		t.Fatalf("no manifest after an install: %v", err)
	}
	if err := os.WriteFile(manifest, append(body, []byte("hooks/dropped.ts\n")...), 0o644); err != nil {
		t.Fatal(err)
	}
	generated := claudeGeneratedFiles(t, dir)
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	assertExists(t, dropped, false)
	for _, p := range generated {
		assertExists(t, p, true)
	}
	assertExists(t, filepath.Join(dir, "hooks", "register.ts"), true)
	if after, _ := os.ReadFile(manifest); strings.Contains(string(after), "dropped") {
		t.Fatalf("the manifest still names a file this build does not ship:\n%s", after)
	}
}

func TestInstallClaudeMod_withoutAManifestRemovesStaleFilesBesideTheShippedOnes(t *testing.T) {
	home := t.TempDir()
	dir := claudeModDirs(home)[0]
	stale := writeModFile(t, dir, "hooks/ask-pane.tsx")
	generated := claudeGeneratedFiles(t, dir)
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	assertExists(t, stale, false)
	for _, p := range generated {
		assertExists(t, p, true)
	}
}

func TestInstallClaudeMod_ignoresAManifestEntryOutsideTheModFolder(t *testing.T) {
	home := t.TempDir()
	dir := claudeModDirs(home)[0]
	outside := writeModFile(t, home, "keep.txt")
	writeModFile(t, dir, claudeModManifest)
	if err := os.WriteFile(filepath.Join(dir, claudeModManifest), []byte("../../keep.txt\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installClaudeMod(home, fakeWshPath(t)); err != nil {
		t.Fatal(err)
	}
	assertExists(t, outside, true)
}

func TestInstallClaudeAskSettings_writesAndRestoresTheLockedRules(t *testing.T) {
	home := t.TempDir()
	if err := installClaudeAskSettings(home); err != nil {
		t.Fatal(err)
	}
	path := claudeAskSettingsPath(home)
	if path != filepath.Join(home, ".arc", "claude-ask.json") {
		t.Fatalf("path = %s; the launcher and agentsessions pass .arc/claude-ask.json relative to home", path)
	}
	read := func() map[string]any {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("settings not written: %v", err)
		}
		var s map[string]any
		if err := json.Unmarshal(b, &s); err != nil {
			t.Fatalf("settings not valid json: %v", err)
		}
		return s
	}
	perms, _ := read()["permissions"].(map[string]any)
	if perms["disableBypassPermissionsMode"] != "disable" || perms["disableAutoMode"] != "disable" {
		t.Fatalf("bypass and auto mode must be off: %v", perms)
	}
	has := func(key, rule string) bool {
		list, _ := perms[key].([]any)
		return containsString(list, rule)
	}
	for _, rule := range []string{"Edit", "Write", "NotebookEdit", "Read(~/.ssh/**)", "Read(**/.env)"} {
		if !has("deny", rule) {
			t.Errorf("deny lacks %s", rule)
		}
	}
	if !has("ask", "Bash") {
		t.Error("ask lacks Bash: a shell command allowed in the user's settings would run unasked")
	}
	// a loosened copy is put back on the next launch
	if err := os.WriteFile(path, []byte(`{"permissions":{"defaultMode":"bypassPermissions"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installClaudeAskSettings(home); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(path); string(b) != claudeAskSettings {
		t.Fatalf("an edited copy was not restored: %s", b)
	}
}

func stubClaudeVersion(t *testing.T, out string, err error) {
	t.Helper()
	orig := claudeVersionOutput
	claudeVersionOutput = func() (string, error) { return out, err }
	t.Cleanup(func() { claudeVersionOutput = orig })
}

func TestParseClaudeVersion(t *testing.T) {
	if v, ok := parseClaudeVersion("2.1.287 (Claude Code)\n"); !ok || v != [3]int{2, 1, 287} {
		t.Fatalf("got %v %v", v, ok)
	}
	if _, ok := parseClaudeVersion("command not found"); ok {
		t.Fatal("garbage parsed as a version")
	}
}

func TestClaudeSupportsMods(t *testing.T) {
	cases := []struct {
		out  string
		err  error
		want bool
	}{
		{"2.1.287 (Claude Code)", nil, true},
		{"2.1.286 (Claude Code)", nil, false},
		{"2.2.0 (Claude Code)", nil, true},
		{"10.0.0 (Claude Code)", nil, true},
		{"", os.ErrNotExist, false},
		{"weird", nil, false},
	}
	for _, c := range cases {
		stubClaudeVersion(t, c.out, c.err)
		if got := claudeSupportsMods(); got != c.want {
			t.Errorf("claudeSupportsMods(%q, %v) = %v, want %v", c.out, c.err, got, c.want)
		}
	}
}

func TestUnwrapStatusLine(t *testing.T) {
	skipUnlessWindows(t)
	wrapped := mergeStatusLine(map[string]any{"statusLine": map[string]any{"type": "command", "command": `bash /x/sl.sh`, "padding": 1.0}}, testWsh)
	sl := unwrapStatusLine(wrapped)["statusLine"].(map[string]any)
	if sl["command"] != `bash /x/sl.sh` || sl["padding"] != 1.0 || sl["type"] != "command" {
		t.Fatalf("original statusLine not restored: %v", sl)
	}

	arcOnly := mergeStatusLine(map[string]any{}, testWsh)
	if _, present := unwrapStatusLine(arcOnly)["statusLine"]; present {
		t.Fatal("a statusLine arcterm added with no original command should be removed")
	}

	user := map[string]any{"statusLine": map[string]any{"type": "command", "command": `bash /mine.sh`}}
	if unwrapStatusLine(user)["statusLine"].(map[string]any)["command"] != `bash /mine.sh` {
		t.Fatal("a statusLine arcterm does not manage must be left alone")
	}
	if _, present := unwrapStatusLine(map[string]any{})["statusLine"]; present {
		t.Fatal("unwrap invented a statusLine")
	}
}

func TestConfigIsHealthy_modsSupportedWantsNoWrapper(t *testing.T) {
	skipUnlessWindows(t)
	hooks := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeAgentHooks(map[string]any{}, testWsh), testModDir))
	wrapped := mergeStatusLine(hooks, testWsh)
	if configIsHealthy(wrapped, testWsh, []string{testModDir}, true) {
		t.Fatal("a wrapped statusLine must not be healthy once mods are supported, or it is never unwrapped")
	}
	if !configIsHealthy(unwrapStatusLine(wrapped), testWsh, []string{testModDir}, true) {
		t.Fatal("an unwrapped config should be healthy when mods are supported")
	}
	if configIsHealthy(unwrapStatusLine(wrapped), testWsh, []string{testModDir}, false) {
		t.Fatal("without mod support the wrapper is required")
	}
}

// managedHookEntries returns the hook maps arcterm wrote under one event, keyed by "<matcher>|<args>".
func managedHookEntries(t *testing.T, cfg map[string]any, event string) map[string]map[string]any {
	t.Helper()
	out := map[string]map[string]any{}
	groups, _ := cfg["hooks"].(map[string]any)[event].([]any)
	for _, g := range groups {
		gm, _ := g.(map[string]any)
		matcher, _ := gm["matcher"].(string)
		hs, _ := gm["hooks"].([]any)
		for _, h := range hs {
			hm, _ := h.(map[string]any)
			c, _ := hm["command"].(string)
			if !isManagedCommand(c) {
				continue
			}
			_, args := splitFirstToken(c)
			out[matcher+"|"+args] = hm
		}
	}
	return out
}

func TestPerToolReportsRunInTheBackground(t *testing.T) {
	skipUnlessWindows(t)
	cfg := mergeAgentHooks(map[string]any{}, testWsh)
	for _, tc := range []struct {
		event, key string
		async      bool
	}{
		{"PreToolUse", "|agent-hook", true},
		{"PostToolUse", "|agent-hook", true},
		// the permission report decides nothing, so claude does not wait on it either
		{"PermissionRequest", "|agent-hook", true},
		// the ask hooks answer claude, and a headless claude kills a background Stop at teardown
		{"PreToolUse", "AskUserQuestion|ask", false},
		{"PostToolUse", "AskUserQuestion|ask --clear", false},
		{"Stop", "|agent-hook", false},
		{"UserPromptSubmit", "|agent-hook", false},
	} {
		hm, ok := managedHookEntries(t, cfg, tc.event)[tc.key]
		if !ok {
			t.Fatalf("%s %q is not installed", tc.event, tc.key)
		}
		if async, _ := hm["async"].(bool); async != tc.async {
			t.Errorf("%s %q async = %v, want %v", tc.event, tc.key, async, tc.async)
		}
	}
}

func TestConfigIsHealthy_rewritesAHookWrittenBeforeItRanInTheBackground(t *testing.T) {
	skipUnlessWindows(t)
	full := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeStatusLine(mergeAgentHooks(map[string]any{}, testWsh), testWsh), testModDir))
	delete(managedHookEntries(t, full, "PostToolUse")["|agent-hook"], "async")
	if configIsHealthy(full, testWsh, []string{testModDir}, false) {
		t.Fatal("a blocking per-tool hook from an older install should NOT be healthy")
	}
	if !configIsHealthy(mergeAgentHooks(full, testWsh), testWsh, []string{testModDir}, false) {
		t.Fatal("a reinstall should leave the config healthy")
	}
}

func agyTestHome(t *testing.T, withCLI bool) string {
	t.Helper()
	home := t.TempDir()
	if withCLI {
		if err := os.MkdirAll(filepath.Join(home, ".gemini", "antigravity-cli"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return home
}

func agyHooksPath(home string) string {
	return filepath.Join(home, ".gemini", "config", "hooks.json")
}

func readAgyHooks(t *testing.T, home string) map[string]any {
	t.Helper()
	b, err := os.ReadFile(agyHooksPath(home))
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatalf("hooks.json is not JSON: %v\n%s", err, b)
	}
	return out
}

func agyWantHooks(wsh string) map[string]any {
	flat := func(event string) []any {
		return []any{map[string]any{"type": "command", "command": `"` + wsh + `" agy-hook ` + event, "timeout": float64(10)}}
	}
	group := func(event string, timeout float64) []any {
		return []any{map[string]any{
			"matcher": "*",
			"hooks":   []any{map[string]any{"type": "command", "command": `"` + wsh + `" agy-hook ` + event, "timeout": timeout}},
		}}
	}
	return map[string]any{
		"PreInvocation": flat("PreInvocation"),
		"Stop":          flat("Stop"),
		"PostToolUse":   group("PostToolUse", 10),
		"PreToolUse":    group("PreToolUse", 3720),
	}
}

func TestInstallAgyHooksSkipsWithoutAgyData(t *testing.T) {
	home := agyTestHome(t, false)
	if err := installAgyHooks(home, "/h/.arc/bin/wsh"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, ".gemini")); !os.IsNotExist(err) {
		t.Fatalf("nothing should be created without antigravity-cli, stat err = %v", err)
	}
}

func TestInstallAgyHooksFreshInstall(t *testing.T) {
	home := agyTestHome(t, true)
	const wsh = "/h/.arc/bin/wsh"
	if err := installAgyHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	got := readAgyHooks(t, home)
	want := map[string]any{"arcterm": agyWantHooks(wsh)}
	if !reflect.DeepEqual(got, want) {
		gb, _ := json.MarshalIndent(got, "", "  ")
		wb, _ := json.MarshalIndent(want, "", "  ")
		t.Fatalf("hooks.json mismatch\n got: %s\nwant: %s", gb, wb)
	}
}

func TestInstallAgyHooksKeepsOtherKeysAndReplacesStale(t *testing.T) {
	home := agyTestHome(t, true)
	if err := os.MkdirAll(filepath.Dir(agyHooksPath(home)), 0o755); err != nil {
		t.Fatal(err)
	}
	seed := `{"claude-mem":{"PreToolUse":[{"matcher":"*","hooks":[{"type":"command","command":"mem","timeout":5}]}]},` +
		`"arcterm":{"Stop":[{"type":"command","command":"old","timeout":1}],"SessionStart":[{"type":"command","command":"gone"}]}}`
	if err := os.WriteFile(agyHooksPath(home), []byte(seed), 0o644); err != nil {
		t.Fatal(err)
	}
	const wsh = "/h/.arc/bin/wsh"
	if err := installAgyHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	got := readAgyHooks(t, home)
	var wantMem map[string]any
	if err := json.Unmarshal([]byte(`{"PreToolUse":[{"matcher":"*","hooks":[{"type":"command","command":"mem","timeout":5}]}]}`), &wantMem); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got["claude-mem"], wantMem) {
		t.Fatalf("claude-mem changed: %v", got["claude-mem"])
	}
	if !reflect.DeepEqual(got["arcterm"], agyWantHooks(wsh)) {
		t.Fatalf("arcterm key not replaced: %v", got["arcterm"])
	}
}

func TestInstallAgyHooksIdempotent(t *testing.T) {
	home := agyTestHome(t, true)
	const wsh = "/h/.arc/bin/wsh"
	if err := installAgyHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-time.Hour).Truncate(time.Second)
	if err := os.Chtimes(agyHooksPath(home), old, old); err != nil {
		t.Fatal(err)
	}
	if err := installAgyHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	fi, err := os.Stat(agyHooksPath(home))
	if err != nil {
		t.Fatal(err)
	}
	if !fi.ModTime().Equal(old) {
		t.Fatalf("second run rewrote the file: mtime %v, want %v", fi.ModTime(), old)
	}
	if _, err := os.Stat(agyHooksPath(home) + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("temp file left behind, stat err = %v", err)
	}
}

func TestInstallAgyHooksRejectsNonObject(t *testing.T) {
	for _, content := range []string{"not json", "[]", "null", `"s"`} {
		home := agyTestHome(t, true)
		if err := os.MkdirAll(filepath.Dir(agyHooksPath(home)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(agyHooksPath(home), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		err := installAgyHooks(home, "/h/.arc/bin/wsh")
		if err == nil {
			t.Fatalf("%q: want an error", content)
		}
		if !strings.Contains(err.Error(), "hooks.json") {
			t.Fatalf("%q: error should name the file, got %v", content, err)
		}
		b, _ := os.ReadFile(agyHooksPath(home))
		if string(b) != content {
			t.Fatalf("%q: file was modified to %q", content, b)
		}
	}
}

func TestInstallAgyHooksQuotesWshPath(t *testing.T) {
	for _, wsh := range []string{`/home/a b/.arc/bin/wsh`, `C:\Users\First Last\.arc\bin\wsh.exe`} {
		home := agyTestHome(t, true)
		if err := installAgyHooks(home, wsh); err != nil {
			t.Fatal(err)
		}
		got := readAgyHooks(t, home)
		if !reflect.DeepEqual(got["arcterm"], agyWantHooks(wsh)) {
			t.Fatalf("%s: commands not quoted intact: %v", wsh, got["arcterm"])
		}
	}
}

func TestCodexHookCommand(t *testing.T) {
	const wsh = `C:\Users\Jane Doe\.arc\bin\wsh.exe`
	if got := codexHookCommand(wsh, "windows"); got != `& "C:\Users\Jane Doe\.arc\bin\wsh.exe" codex-hook` {
		t.Errorf("windows command = %q", got)
	}
	if got := codexHookCommand("/Users/a b/.arc/bin/wsh", "darwin"); got != `"/Users/a b/.arc/bin/wsh" codex-hook` {
		t.Errorf("posix command = %q", got)
	}
	for _, c := range []struct {
		command string
		want    bool
	}{
		{codexHookCommand(wsh, "windows"), true},
		{codexHookCommand("/old/wsh-0.9.0-darwin.arm64", "darwin"), true},
		{"C:/Users/x/.orca/agent-hooks/codex-hook.cmd", false},
		{`"C:\x\wsh.exe" agent-hook`, false},
	} {
		if got := isCodexManagedCommand(c.command); got != c.want {
			t.Errorf("isCodexManagedCommand(%q) = %v, want %v", c.command, got, c.want)
		}
	}
}

func codexTestDoc(t *testing.T, s string) map[string]any {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal([]byte(s), &doc); err != nil {
		t.Fatal(err)
	}
	return doc
}

func codexEventCommands(doc map[string]any, event string) []string {
	hooks, _ := doc["hooks"].(map[string]any)
	groups, _ := hooks[event].([]any)
	var out []string
	for _, g := range groups {
		for _, h := range g.(map[string]any)["hooks"].([]any) {
			out = append(out, h.(map[string]any)["command"].(string))
		}
	}
	return out
}

func TestMergeCodexHooksKeepsOtherGroupsInPlace(t *testing.T) {
	const orca = "C:/Users/x/.orca/agent-hooks/codex-hook.cmd"
	seed := codexTestDoc(t, `{"description":"mine","hooks":{
		"Stop":[{"hooks":[{"type":"command","command":"`+orca+`","timeout":10}]}],
		"PreToolUse":[{"hooks":[{"type":"command","command":"& \"C:/old/wsh-0.1.exe\" codex-hook","timeout":5}]},
			{"hooks":[{"type":"command","command":"`+orca+`","timeout":10}]}],
		"SessionEnd":[{"hooks":[{"type":"command","command":"\"/old/wsh\" codex-hook"}]}],
		"SubagentStart":[{"hooks":[{"type":"command","command":"`+orca+`"}]}]}}`)
	const wsh = `C:\h\.arc\bin\wsh.exe`
	got := mergeCodexHooks(seed, wsh, "windows")
	ours := codexHookCommand(wsh, "windows")

	if got["description"] != "mine" {
		t.Errorf("top-level description lost: %v", got["description"])
	}
	// appended after Orca's group, which keeps index 0 and so its trust
	if c := codexEventCommands(got, "Stop"); !reflect.DeepEqual(c, []string{orca, ours}) {
		t.Errorf("Stop = %v", c)
	}
	// rewritten where it stood: Orca's group stays at index 1
	if c := codexEventCommands(got, "PreToolUse"); !reflect.DeepEqual(c, []string{ours, orca}) {
		t.Errorf("PreToolUse = %v", c)
	}
	pre := got["hooks"].(map[string]any)["PreToolUse"].([]any)[0].(map[string]any)["hooks"].([]any)[0].(map[string]any)
	if pre["async"] != true || pre["timeout"] != 10 {
		t.Errorf("PreToolUse handler = %v, want async with timeout 10", pre)
	}
	if _, ok := got["hooks"].(map[string]any)["SessionEnd"]; ok {
		t.Error("an arcterm group under an event it no longer manages should be removed")
	}
	if c := codexEventCommands(got, "SubagentStart"); !reflect.DeepEqual(c, []string{orca}) {
		t.Errorf("SubagentStart = %v", c)
	}
	for _, ch := range codexHooks {
		if c := codexEventCommands(got, ch.Event); len(c) == 0 || !slices.Contains(c, ours) {
			t.Errorf("%s has no arcterm handler: %v", ch.Event, c)
		}
	}
	if seed["hooks"].(map[string]any)["SessionEnd"] == nil {
		t.Error("merge mutated its input")
	}
}

func TestInstallCodexHooks(t *testing.T) {
	home := t.TempDir()
	const wsh = "/h/.arc/bin/wsh"
	if err := installCodexHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, ".codex")); !os.IsNotExist(err) {
		t.Fatalf("nothing should be created before Codex has run, stat err = %v", err)
	}
	if err := os.MkdirAll(filepath.Join(home, ".codex"), 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(home, ".codex", "hooks.json")
	if err := installCodexHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	first, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(first), `\u0026`) {
		t.Errorf("hooks.json escapes the command: %s", first)
	}
	if err := installCodexHooks(home, wsh); err != nil {
		t.Fatal(err)
	}
	second, _ := os.ReadFile(path)
	if string(first) != string(second) {
		t.Errorf("second install changed the file\nfirst: %s\nsecond: %s", first, second)
	}
	if err := os.WriteFile(path, []byte("[1]"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installCodexHooks(home, wsh); err == nil {
		t.Error("a hooks.json that is not an object should be reported")
	}
	if b, _ := os.ReadFile(path); string(b) != "[1]" {
		t.Errorf("a bad hooks.json should be left alone, got %s", b)
	}
}

func TestMergeClaudeCleanupPeriod_setsNinetyWhenAbsent(t *testing.T) {
	got := mergeClaudeCleanupPeriod(map[string]any{"env": map[string]any{"A": "1"}})
	b, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), `"cleanupPeriodDays":90`) {
		t.Fatalf("cleanupPeriodDays 90 missing from %s", b)
	}
	if !strings.Contains(string(b), `"A":"1"`) {
		t.Fatalf("the existing env was lost from %s", b)
	}
}

func TestMergeClaudeCleanupPeriod_keepsTheUsersValue(t *testing.T) {
	for _, v := range []float64{7, 0} {
		got := mergeClaudeCleanupPeriod(map[string]any{"cleanupPeriodDays": v})
		if got["cleanupPeriodDays"] != v {
			t.Fatalf("cleanupPeriodDays = %v, want the person's %v", got["cleanupPeriodDays"], v)
		}
	}
}

func TestMergeClaudeCleanupPeriod_doesNotMutateItsInput(t *testing.T) {
	in := map[string]any{}
	mergeClaudeCleanupPeriod(in)
	if _, set := in["cleanupPeriodDays"]; set {
		t.Fatal("the input map was written to")
	}
}

// posix paths, so it runs on every OS: a Windows path is one token to filepath.Base on a Mac, and its drive colon splits
// a plugin-dirs list there
func TestConfigIsHealthy_requiresCleanupPeriod(t *testing.T) {
	const wsh, modDir = "/h/.arc/bin/wsh", "/h/.arc/claude-mod"
	full := mergeClaudeCleanupPeriod(mergeClaudePluginDirs(mergeStatusLine(mergeAgentHooks(map[string]any{}, wsh), wsh), modDir))
	if !configIsHealthy(full, wsh, []string{modDir}, false) {
		t.Fatal("a config built by the full merge chain should be healthy")
	}
	delete(full, "cleanupPeriodDays")
	if configIsHealthy(full, wsh, []string{modDir}, false) {
		t.Fatal("a config without cleanupPeriodDays must not be healthy, or an upgrade never writes it")
	}
}

// stubInstallHome points the install at a throwaway home with no claude, opencode or pi on PATH.
func stubInstallHome(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("HOME", home)
	stubClaudeVersion(t, "", os.ErrNotExist)
	origOpencode, origPi := opencodeLookPath, piLookPath
	opencodeLookPath = func(string) (string, error) { return "", os.ErrNotExist }
	piLookPath = func(string) (string, error) { return "", os.ErrNotExist }
	t.Cleanup(func() { opencodeLookPath, piLookPath = origOpencode, origPi })
	return home
}

// a settings.json that exists but cannot be read (a sharing violation at launch; a directory stands in
// here, which fails the read the same way on every OS) must stop the install, never be taken for "no
// settings" and replaced by an Arc-only file (kael e84190ea4)
func TestInstallAgentHooks_unreadableSettingsAreNotReplaced(t *testing.T) {
	home := stubInstallHome(t)
	path := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(path, 0o755); err != nil {
		t.Fatal(err)
	}
	err := installAgentHooksRun(nil, nil)
	if err == nil || !strings.Contains(err.Error(), "reading") {
		t.Fatalf("install err = %v, want a read error", err)
	}
	if _, serr := os.Stat(path + ".tmp"); serr == nil {
		t.Fatalf("install wrote %s.tmp over unreadable settings", path)
	}
}

// a Claude mod or ask-settings file that cannot be written fails the install only after the other agents' hooks
// land; a failed mod also leaves settings.json alone, so it never names a half-written mod folder
func TestInstallAgentHooks_claudeFileFailureStillInstallsTheOthers(t *testing.T) {
	// a plain file where a folder is expected, or a folder where a file is expected, fails the write on every OS
	cases := []struct {
		name         string
		block        func(home string) error
		wantSettings bool
	}{
		{"mod", func(home string) error {
			dir := claudeModDirs(home)[0]
			if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
				return err
			}
			return os.WriteFile(dir, []byte("x"), 0o644)
		}, false},
		{"ask settings", func(home string) error { return os.MkdirAll(claudeAskSettingsPath(home), 0o755) }, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home := stubInstallHome(t)
			if err := os.MkdirAll(filepath.Join(home, ".codex"), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := tc.block(home); err != nil {
				t.Fatal(err)
			}
			if err := installAgentHooksRun(nil, nil); err == nil {
				t.Fatal("install succeeded with an unwritable Claude file")
			}
			if _, err := os.Stat(filepath.Join(home, ".codex", "hooks.json")); err != nil {
				t.Fatalf("Codex hooks were skipped: %v", err)
			}
			_, err := os.Stat(filepath.Join(home, ".claude", "settings.json"))
			if gotSettings := err == nil; gotSettings != tc.wantSettings {
				t.Fatalf("settings.json written = %v, want %v", gotSettings, tc.wantSettings)
			}
		})
	}
}

func TestMergePiSettingsDefaults_unreadableSettingsAreNotReplaced(t *testing.T) {
	home := t.TempDir()
	path := filepath.Join(home, ".pi", "agent", "settings.json")
	if err := os.MkdirAll(path, 0o755); err != nil {
		t.Fatal(err)
	}
	_, _, err := mergePiSettingsDefaults(home)
	if err == nil || !strings.Contains(err.Error(), "reading") {
		t.Fatalf("merge err = %v, want a read error", err)
	}
	if _, serr := os.Stat(path + ".tmp"); serr == nil {
		t.Fatalf("merge wrote %s.tmp over unreadable settings", path)
	}
}

// agy's and Codex's hooks.json are read through the same helper, so a file that cannot be read is not replaced either
func TestInstallAgyAndCodexHooks_unreadableHooksAreNotReplaced(t *testing.T) {
	home := agyTestHome(t, true)
	if err := os.MkdirAll(agyHooksPath(home), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := installAgyHooks(home, testWsh); err == nil || !strings.Contains(err.Error(), "reading") {
		t.Fatalf("agy install err = %v, want a read error", err)
	}
	codexPath := filepath.Join(home, ".codex", "hooks.json")
	if err := os.MkdirAll(codexPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := installCodexHooks(home, testWsh); err == nil || !strings.Contains(err.Error(), "reading") {
		t.Fatalf("codex install err = %v, want a read error", err)
	}
	for _, p := range []string{agyHooksPath(home), codexPath} {
		if fi, err := os.Stat(p); err != nil || !fi.IsDir() {
			t.Fatalf("%s was replaced (stat err = %v)", p, err)
		}
	}
}

// a missing or blank settings file is no settings, a BOM is dropped (Windows PowerShell 5's Set-Content -Encoding
// UTF8 starts the file with one), any other read error comes back (kael e84190ea4, e2c1dfeab)
func TestReadSettingsFile(t *testing.T) {
	dir := t.TempDir()
	if b, err := readSettingsFile(filepath.Join(dir, "missing.json")); b != nil || err != nil {
		t.Fatalf("missing file: got %q, %v", b, err)
	}
	write := func(name, body string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		return p
	}
	if b, err := readSettingsFile(write("blank.json", " \r\n\t")); b != nil || err != nil {
		t.Fatalf("blank file: got %q, %v", b, err)
	}
	if b, err := readSettingsFile(write("bom-blank.json", "\xEF\xBB\xBF\n")); b != nil || err != nil {
		t.Fatalf("a BOM and nothing else: got %q, %v", b, err)
	}
	if b, err := readSettingsFile(write("bom.json", "\xEF\xBB\xBF"+`{"model":"opus"}`)); err != nil || string(b) != `{"model":"opus"}` {
		t.Fatalf("BOM file: got %q, %v", b, err)
	}
	if b, err := readSettingsFile(dir); b != nil || err == nil || !strings.Contains(err.Error(), "reading") {
		t.Fatalf("unreadable file: got %q, %v, want a read error", b, err)
	}
}

// a settings.json with a BOM installs and keeps what it held, instead of failing the install on every launch
func TestInstallAgentHooks_readsASettingsFileWithABOM(t *testing.T) {
	home := stubInstallHome(t)
	path := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("\xEF\xBB\xBF"+`{"model":"opus"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installAgentHooksRun(nil, nil); err != nil {
		t.Fatalf("install: %v", err)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatalf("the rewritten settings do not parse: %v\n%s", err, b)
	}
	if got["model"] != "opus" {
		t.Fatalf("the user's model was lost: %s", b)
	}
	if _, ok := got["hooks"]; !ok {
		t.Fatalf("the hooks were not installed: %s", b)
	}
}

// claude --version can take seconds; a settings.json written meanwhile (a running claude, Settings > Skim)
// must be what the install merges into, not the copy read before the probe (kael 6fa51ef03)
func TestInstallAgentHooks_keepsAWriteMadeDuringTheVersionProbe(t *testing.T) {
	home := stubInstallHome(t)
	path := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	claudeVersionOutput = func() (string, error) {
		if err := os.WriteFile(path, []byte(`{"model":"opus"}`), 0o644); err != nil {
			t.Fatal(err)
		}
		return "", os.ErrNotExist
	}
	if err := installAgentHooksRun(nil, nil); err != nil {
		t.Fatalf("install: %v", err)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatal(err)
	}
	if got["model"] != "opus" {
		t.Fatalf("the write made during the probe was lost: %s", b)
	}
}

// a Claude settings.json the install cannot parse fails the install, but the opencode, pi, agy and Codex
// integrations beside it still land (kael e2c1dfeab)
func TestInstallAgentHooks_unparseableClaudeSettingsStillInstallTheOtherAgents(t *testing.T) {
	home := stubInstallHome(t)
	piLookPath = func(string) (string, error) { return "pi", nil }
	opencodeLookPath = func(string) (string, error) { return "opencode", nil }
	for _, d := range []string{filepath.Join(home, ".gemini", "antigravity-cli"), filepath.Join(home, ".codex")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"model":`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installAgentHooksRun(nil, nil); err == nil || !strings.Contains(err.Error(), "parsing") {
		t.Fatalf("install err = %v, want the parse error", err)
	}
	if b, _ := os.ReadFile(path); string(b) != `{"model":` {
		t.Fatalf("unparseable settings were rewritten: %s", b)
	}
	for _, p := range []string{
		filepath.Join(home, ".pi", "agent", "settings.json"),
		filepath.Join(home, ".config", "opencode", "plugins", "waveterm-status.js"),
		agyHooksPath(home),
		filepath.Join(home, ".codex", "hooks.json"),
	} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("%s was not installed: %v", p, err)
		}
	}
}

// a user's hook sharing a group with an Arc hook survives the rewrite; only Arc's own hook is replaced
// (kael a341995a8)
func TestMergeAgentHooksKeepsForeignHookInAManagedGroup(t *testing.T) {
	skipUnlessWindows(t)
	existing := map[string]any{
		"hooks": map[string]any{
			"Stop": []any{
				map[string]any{"matcher": "*", "hooks": []any{
					map[string]any{"type": "command", "command": `C:\old\wsh.exe agent-hook`},
					map[string]any{"type": "command", "command": "node C:/tools/my-stop-notify.js"},
				}},
			},
		},
	}
	got := mergeAgentHooks(existing, testWsh)
	found := false
	for _, g := range got["hooks"].(map[string]any)["Stop"].([]any) {
		gm := g.(map[string]any)
		for _, h := range gm["hooks"].([]any) {
			c := h.(map[string]any)["command"].(string)
			if c == "node C:/tools/my-stop-notify.js" {
				found = true
				if gm["matcher"] != "*" {
					t.Errorf("the user's group lost its matcher: %v", gm)
				}
			}
			if strings.Contains(c, `C:\old\wsh.exe`) {
				t.Fatalf("stale Arc hook kept: %q", c)
			}
		}
	}
	if !found {
		t.Fatal("user hook in a group with an Arc hook was dropped")
	}
	if n := countManaged(t, got); n != len(managedHooks) {
		t.Fatalf("managed entries = %d, want %d", n, len(managedHooks))
	}
	if again := mergeAgentHooks(got, testWsh); countManaged(t, again) != len(managedHooks) {
		t.Fatal("re-merge duplicated managed entries")
	}
}

// a malformed ~/.gemini/config/hooks.json fails the install, but only after the pi and Codex integrations after it
// have landed: it used to return at once and leave them out on every launch
func TestInstallAgentHooks_malformedAgyHooksStillInstallTheOthers(t *testing.T) {
	home := stubInstallHome(t)
	piLookPath = func(string) (string, error) { return "pi", nil }
	for _, d := range []string{filepath.Join(home, ".gemini", "antigravity-cli"), filepath.Join(home, ".codex")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Dir(agyHooksPath(home)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(agyHooksPath(home), []byte(`{"hooks":`), 0o644); err != nil {
		t.Fatal(err)
	}
	err := installAgentHooksRun(nil, nil)
	if err == nil || !strings.Contains(err.Error(), agyHooksPath(home)) {
		t.Fatalf("install err = %v, want the agy hooks error", err)
	}
	if b, _ := os.ReadFile(agyHooksPath(home)); string(b) != `{"hooks":` {
		t.Fatalf("malformed agy hooks were rewritten: %s", b)
	}
	for _, p := range []string{
		filepath.Join(home, ".pi", "agent", "settings.json"),
		filepath.Join(home, ".codex", "hooks.json"),
		filepath.Join(home, ".claude", "settings.json"),
	} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("%s was not installed: %v", p, err)
		}
	}
}
