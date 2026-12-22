// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/spf13/cobra"
	claudemods "github.com/wavetermdev/waveterm/claude"
	"github.com/wavetermdev/waveterm/pkg/agyhook"
	"github.com/wavetermdev/waveterm/pkg/stablewsh"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// managedHook is one (event, matcher) hook arcterm owns in the user's settings.json.
type managedHook struct {
	Event   string
	Matcher string // "" => no matcher key (matches all)
	Args    string // wsh subcommand + flags, e.g. "agent-hook", "ask", "ask --clear"
	Timeout int
	// Async runs the hook in the background, so claude does not wait for it. The two reports that fire on every
	// tool call take it, and so does the permission report: a PermissionRequest hook may decide the prompt, and this
	// one only reports it, so claude must not wait on it before it shows the prompt. The rest fire once a turn, and
	// a headless claude kills an async hook still running at teardown, which would lose a Stop.
	Async bool
}

// order is deterministic so re-runs produce stable output
var managedHooks = []managedHook{
	{Event: "PreToolUse", Args: "agent-hook", Timeout: 10, Async: true},
	// the subagent gate (cap, then ask the person) must answer before the call: claude ignores an async
	// hook's decision, so it cannot ride on the per-tool report above
	{Event: "PreToolUse", Matcher: "Agent|Task", Args: "agent-hook --gate", Timeout: 10},
	{Event: "PreToolUse", Matcher: "AskUserQuestion", Args: "ask", Timeout: 3600},
	// Claude's EndConversation ends the chat but leaves its tab open: this closes the tab as the person's close would.
	// Synchronous, so the close is asked before the tool returns and the session goes
	{Event: "PreToolUse", Matcher: "EndConversation", Args: "agent-hook --end-conversation", Timeout: 10},
	{Event: "PostToolUse", Args: "agent-hook", Timeout: 10, Async: true},
	{Event: "PostToolUse", Matcher: "AskUserQuestion", Args: "ask --clear", Timeout: 10},
	// synchronous: its output is the turn's added context, which a background hook's never reaches
	{Event: "PostToolUse", Matcher: "Skill", Args: "agent-hook --skill-context", Timeout: 10},
	{Event: "Notification", Args: "agent-hook", Timeout: 10},
	// the permission prompt, with its tool and input: waiting, and a request for the chat view's Allow / Deny card
	{Event: "PermissionRequest", Args: "agent-hook", Timeout: 10, Async: true},
	{Event: "Stop", Args: "agent-hook", Timeout: 10},
	// a turn an API error ended (a usage limit, above all): idle, and for the rate limit the pause of its run
	{Event: "StopFailure", Args: "agent-hook", Timeout: 10},
	{Event: "SubagentStop", Args: "agent-hook", Timeout: 10},
	{Event: "UserPromptSubmit", Args: "agent-hook", Timeout: 10},
	// a compaction reports working and its end reports idle: the wake adapter types a lead's handoff
	// /compact as a wake that working confirms, and holds later wakes until the session is back
	{Event: "PreCompact", Args: "agent-hook", Timeout: 10},
	{Event: "SessionStart", Matcher: "compact", Args: "agent-hook", Timeout: 10},
	// a compaction drops a lead's launch prompt, so its orchestration rules come back in its place
	{Event: "SessionStart", Matcher: "compact", Args: "jarvis dag rules --inject", Timeout: 15},
	// a compaction drops a conductor's launch prompt and its chunk plan too: it is told to re-read its kickoff and the plan
	{Event: "SessionStart", Matcher: "compact", Args: "effort reground --inject", Timeout: 15},
	// a paired working agent writes only changes in its arc-pair blocks, so a compaction leaves the list only in arcterm:
	// it comes back to the agent, and to a judge, with the rules for it
	{Event: "SessionStart", Matcher: "compact", Args: "pair context --inject", Timeout: 10},
	// /clear opens a new transcript: report it now so the cockpit follows the new file before the next prompt
	{Event: "SessionStart", Matcher: "clear", Args: "agent-hook", Timeout: 10},
	// a resume (--resume, /resume) is silent until its next prompt: report it at its prompt, with its title
	{Event: "SessionStart", Matcher: "resume", Args: "agent-hook", Timeout: 10},
	// a new session is silent until its first prompt too: report it at its prompt, so it does not read working
	{Event: "SessionStart", Matcher: "startup", Args: "agent-hook", Timeout: 10},
	// the shell outlives claude, so only this report tells the roster the session is gone
	{Event: "SessionEnd", Args: "agent-hook", Timeout: 10},
}

func managedEventOrder() []string {
	seen := map[string]bool{}
	var order []string
	for _, mh := range managedHooks {
		if !seen[mh.Event] {
			seen[mh.Event] = true
			order = append(order, mh.Event)
		}
	}
	return order
}

// managedEventScan is every event the merge and the health check must visit: the events arcterm manages
// now, then any other event already in the file. Visiting the file's own events is what lets a hook
// arcterm wrote under an event it no longer manages still be pruned — when agent-memory-hook was removed
// it took SessionEnd out of managedHooks entirely, and a scan over managedHooks alone would never
// look at the stale group again. Extras are sorted so output stays deterministic across runs.
func managedEventScan(hooks map[string]any) []string {
	order := managedEventOrder()
	managed := map[string]bool{}
	for _, e := range order {
		managed[e] = true
	}
	extra := make([]string, 0, len(hooks))
	for e := range hooks {
		if !managed[e] {
			extra = append(extra, e)
		}
	}
	sort.Strings(extra)
	return append(order, extra...)
}

// isManagedCommand reports whether a hook command string is one arcterm wrote: the first
// token's basename starts with "wsh" and the remaining args are exactly one of our
// subcommands. Path- and version-independent so app updates self-heal.
func isManagedCommand(command string) bool {
	exe, rest := splitFirstToken(command)
	if exe == "" {
		return false
	}
	base := strings.ToLower(filepath.Base(exe))
	if !strings.HasPrefix(base, "wsh") {
		return false
	}
	switch strings.TrimSpace(rest) {
	// the agent-memory-* entries name removed subcommands and stay listed so a reinstall still
	// recognizes — and therefore strips — a hook an older arcterm wrote
	case "agent-hook", "agent-hook --gate", "agent-hook --skill-context", "agent-hook --end-conversation", "ask", "ask --clear", "jarvis dag rules --inject", "effort reground --inject", "pair context --inject",
		"agent-memory-hook", "agent-memory-project", "agent-memory-project --inject":
		return true
	}
	return false
}

// splitFirstToken splits a command string into its first token (respecting a leading
// double-quoted path) and the remainder.
func splitFirstToken(command string) (string, string) {
	command = strings.TrimSpace(command)
	if command == "" {
		return "", ""
	}
	if command[0] == '"' {
		if end := strings.IndexByte(command[1:], '"'); end >= 0 {
			return command[1 : 1+end], strings.TrimSpace(command[end+2:])
		}
		return command[1:], ""
	}
	if sp := strings.IndexByte(command, ' '); sp >= 0 {
		return command[:sp], strings.TrimSpace(command[sp+1:])
	}
	return command, ""
}

func quotePath(p string) string {
	return `"` + p + `"`
}

// claudeMods are the mods wsh installs: each one's folder in claude/ (embedded by package claude) and the folder
// under ~/.arc it goes to. The view mod is its own plugin because claude never runs a plugin's render hook on a
// transcript row that plugin raised.
var claudeMods = []struct{ src, dir string }{
	{"arc-mod", "claude-mod"},
	{"arc-view-mod", "claude-view-mod"},
}

// retiredClaudeMods are the folders under ~/.arc of mods an earlier build installed and this one does not: skim, which
// is now only published on its own.
var retiredClaudeMods = []string{"claude-skim-mod"}

const claudePluginDirsVar = "CLAUDE_CODE_PLUGIN_DIRS"

// claudeModDirs is where the arcterm Claude mods are installed, in claudeMods' order: fixed and versionless
// like stablewsh.Path, so the CLAUDE_CODE_PLUGIN_DIRS entries naming them never go stale.
func claudeModDirs(home string) []string {
	dirs := make([]string, len(claudeMods))
	for i, mod := range claudeMods {
		dirs[i] = filepath.Join(home, ".arc", mod.dir)
	}
	return dirs
}

func retiredClaudeModDirs(home string) []string {
	dirs := make([]string, len(retiredClaudeMods))
	for i, dir := range retiredClaudeMods {
		dirs[i] = filepath.Join(home, ".arc", dir)
	}
	return dirs
}

// removeRetiredClaudeMods deletes the retired mods' folders, only those holding the manifest an arcterm install wrote.
func removeRetiredClaudeMods(home string) error {
	for _, dir := range retiredClaudeModDirs(home) {
		if _, err := os.Stat(filepath.Join(dir, claudeModManifest)); err != nil {
			continue
		}
		if err := os.RemoveAll(dir); err != nil {
			return fmt.Errorf("removing the retired mod %s: %w", dir, err)
		}
	}
	return nil
}

// installClaudeMod writes the embedded mods into claudeModDirs with the wsh path substituted, and removes
// what an earlier build wrote that this one no longer ships. A file whose bytes already match is left
// alone: every interactive claude session watches its plugin folders and reloads the mod on a write, so
// rewriting on every arcterm launch would reload it everywhere.
func installClaudeMod(home, wshExe string) error {
	for i, dir := range claudeModDirs(home) {
		root := claudeMods[i].src
		var shipped []string
		err := fs.WalkDir(claudemods.FS, root, func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			rel := strings.TrimPrefix(p, root+"/")
			if !claudemods.Shipped(rel) {
				return nil
			}
			body, err := claudemods.FS.ReadFile(p)
			if err != nil {
				return fmt.Errorf("reading embedded %s: %w", p, err)
			}
			want := strings.ReplaceAll(string(body), `"__WSH_PATH__"`, jsonString(wshExe))
			shipped = append(shipped, rel)
			return writeFileIfChanged(filepath.Join(dir, filepath.FromSlash(rel)), want)
		})
		if err != nil {
			return err
		}
		if err := pruneClaudeMod(dir, shipped); err != nil {
			return err
		}
	}
	return nil
}

//go:embed claude-ask-settings.json
var claudeAskSettings string

// claudeAskSettingsPath is the settings file a Claude Code agent started in Home (the New launcher's row for the home
// folder) runs under: no file edits, every shell command asks, secrets unreadable, bypass and auto mode off. The
// launcher passes it as the relative `--settings .arc/claude-ask.json` (a Home agent's cwd is home), and so does the
// resume command agentsessions composes for a claude session in home.
func claudeAskSettingsPath(home string) string {
	return filepath.Join(home, ".arc", "claude-ask.json")
}

// installClaudeAskSettings rewrites the ask settings on every launch, so an edit to the installed copy never loosens a
// Home agent.
func installClaudeAskSettings(home string) error {
	return writeFileIfChanged(claudeAskSettingsPath(home), claudeAskSettings)
}

// claudeModManifest lists, one slash path per line, the files the last install wrote into a mod folder.
const claudeModManifest = ".arc-installed"

// pruneClaudeMod deletes the files an earlier install wrote into dir that this build no longer ships, then records
// what this one wrote. claude writes its own files there too (.claude-plugin/types, tsconfig.json), so only arcterm's
// go: those the manifest names, or, before the first manifest, the files beside the ones this build ships.
func pruneClaudeMod(dir string, shipped []string) error {
	keep := map[string]bool{}
	for _, rel := range shipped {
		keep[rel] = true
	}
	earlier, err := installedClaudeModFiles(dir, shipped)
	if err != nil {
		return err
	}
	for _, rel := range earlier {
		// a hand-edited manifest must not reach outside the folder
		if keep[rel] || !filepath.IsLocal(filepath.FromSlash(rel)) {
			continue
		}
		if err := os.Remove(filepath.Join(dir, filepath.FromSlash(rel))); err != nil && !os.IsNotExist(err) {
			return fmt.Errorf("removing %s the mod no longer ships: %w", rel, err)
		}
	}
	sorted := append([]string(nil), shipped...)
	sort.Strings(sorted)
	return writeFileIfChanged(filepath.Join(dir, claudeModManifest), strings.Join(sorted, "\n")+"\n")
}

// installedClaudeModFiles is what an earlier install wrote into dir: its manifest, or for an install from before
// manifests, every file directly inside a folder this build ships a file into. never the root, where claude keeps
// its tsconfig.json
func installedClaudeModFiles(dir string, shipped []string) ([]string, error) {
	body, err := os.ReadFile(filepath.Join(dir, claudeModManifest))
	if err == nil {
		return strings.Fields(string(body)), nil
	}
	if !os.IsNotExist(err) {
		return nil, fmt.Errorf("reading %s: %w", claudeModManifest, err)
	}
	folders := map[string]bool{}
	for _, rel := range shipped {
		if folder := path.Dir(rel); folder != "." {
			folders[folder] = true
		}
	}
	var files []string
	for folder := range folders {
		entries, err := os.ReadDir(filepath.Join(dir, filepath.FromSlash(folder)))
		if err != nil && !os.IsNotExist(err) {
			return nil, fmt.Errorf("listing %s: %w", folder, err)
		}
		for _, e := range entries {
			if !e.IsDir() {
				files = append(files, path.Join(folder, e.Name()))
			}
		}
	}
	return files, nil
}

// writeFileIfChanged writes body to path through a temp file and a rename, unless path already holds it.
func writeFileIfChanged(path, body string) error {
	if cur, err := os.ReadFile(path); err == nil && string(cur) == body {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("creating %s: %w", filepath.Dir(path), err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(body), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("replacing %s: %w", path, err)
	}
	return nil
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// mergeClaudePluginDirs returns a copy of existing whose env.CLAUDE_CODE_PLUGIN_DIRS lists each of modDirs
// once, last, after the user's own entries in their order. Claude reads that variable from the user
// settings' env block and loads each folder as --plugin-dir, which covers every launch without touching any.
func mergeClaudePluginDirs(existing map[string]any, modDirs ...string) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	env, _ := out["env"].(map[string]any)
	if env == nil {
		env = map[string]any{}
	}
	cur, _ := env[claudePluginDirsVar].(string)
	var entries []string
	for _, e := range filepath.SplitList(cur) {
		if e != "" && !listsPath(modDirs, e) {
			entries = append(entries, e)
		}
	}
	env[claudePluginDirsVar] = strings.Join(append(entries, modDirs...), string(os.PathListSeparator))
	out["env"] = env
	return out
}

// claudeCleanupPeriodDays is how long Claude Code keeps a transcript when the person has not chosen their
// own (its default is 30); the session lists page back through every transcript still on disk.
const claudeCleanupPeriodDays = 90

// mergeClaudeCleanupPeriod returns a copy of existing with cleanupPeriodDays set to claudeCleanupPeriodDays
// when the key is absent. A value the person set, 0 included, is kept.
func mergeClaudeCleanupPeriod(existing map[string]any) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	if _, set := out["cleanupPeriodDays"]; !set {
		out["cleanupPeriodDays"] = claudeCleanupPeriodDays
	}
	return out
}

// dropClaudePluginDirs returns a copy of existing whose env.CLAUDE_CODE_PLUGIN_DIRS lists none of dirs.
func dropClaudePluginDirs(existing map[string]any, dirs []string) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	env, _ := out["env"].(map[string]any)
	cur, _ := env[claudePluginDirsVar].(string)
	if cur == "" {
		return out
	}
	var kept []string
	for _, e := range filepath.SplitList(cur) {
		if !listsPath(dirs, e) {
			kept = append(kept, e)
		}
	}
	env[claudePluginDirsVar] = strings.Join(kept, string(os.PathListSeparator))
	return out
}

// pluginDirsIncludeAny reports whether env.CLAUDE_CODE_PLUGIN_DIRS lists at least one of dirs.
func pluginDirsIncludeAny(existing map[string]any, dirs []string) bool {
	for _, dir := range dirs {
		if pluginDirsInclude(existing, []string{dir}) {
			return true
		}
	}
	return false
}

func listsPath(paths []string, want string) bool {
	for _, p := range paths {
		if samePath(p, want) {
			return true
		}
	}
	return false
}

// pluginDirsInclude reports whether env.CLAUDE_CODE_PLUGIN_DIRS already lists every one of modDirs.
func pluginDirsInclude(existing map[string]any, modDirs []string) bool {
	env, _ := existing["env"].(map[string]any)
	cur, _ := env[claudePluginDirsVar].(string)
	listed := filepath.SplitList(cur)
	for _, dir := range modDirs {
		if !listsPath(listed, dir) {
			return false
		}
	}
	return true
}

// resolveHookWsh returns the wsh path to write into the integrations. A failed refresh keeps an existing
// copy (stale but runnable); only with no copy at all does it fall back to the running binary.
func resolveHookWsh(exe, home string) string {
	stable := stablewsh.Path(home)
	err := stablewsh.Sync(exe, stable)
	if err == nil {
		return stable
	}
	if _, statErr := os.Stat(stable); statErr == nil {
		fmt.Fprintf(os.Stderr, "keeping the existing %s (refresh failed: %v)\n", stable, err)
		return stable
	}
	fmt.Fprintf(os.Stderr, "naming %s in the hooks (no stable copy: %v)\n", exe, err)
	return exe
}

func buildManagedGroup(mh managedHook, wshExe string) map[string]any {
	hook := map[string]any{
		"type":    "command",
		"command": quotePath(wshExe) + " " + mh.Args,
		"timeout": mh.Timeout,
	}
	if mh.Async {
		hook["async"] = true
	}
	group := map[string]any{"hooks": []any{hook}}
	if mh.Matcher != "" {
		group["matcher"] = mh.Matcher
	}
	return group
}

// withoutManagedHooks returns group with arcterm's hooks taken out, and false when nothing else is left in it.
// A group arcterm shares with a user's or another tool's hook keeps that hook, matcher included, so a rewrite
// only replaces arcterm's own.
func withoutManagedHooks(group any) (any, bool) {
	gm, ok := group.(map[string]any)
	if !ok {
		return group, true
	}
	hs, ok := gm["hooks"].([]any)
	if !ok {
		return group, true
	}
	var kept []any
	removed := false
	for _, h := range hs {
		hm, ok := h.(map[string]any)
		if ok {
			if c, ok := hm["command"].(string); ok && isManagedCommand(c) {
				removed = true
				continue
			}
		}
		kept = append(kept, h)
	}
	if !removed {
		// not arcterm's: left exactly as it was, even an empty group
		return group, true
	}
	if len(kept) == 0 {
		return nil, false
	}
	gm["hooks"] = kept
	return gm, true
}

// managedHookAsync is whether arcterm writes the (event, matcher, args) hook as a background one.
func managedHookAsync(event, matcher, args string) bool {
	for _, mh := range managedHooks {
		if mh.Event == event && mh.Matcher == matcher && mh.Args == args {
			return mh.Async
		}
	}
	return false
}

// mergeAgentHooks returns a copy of existing with arcterm's managed hook entries added or
// refreshed, preserving every other key and every non-managed hook group.
func mergeAgentHooks(existing map[string]any, wshExe string) map[string]any {
	// deep copy via round-trip so the caller's map is never mutated
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}

	hooks, _ := out["hooks"].(map[string]any)
	if hooks == nil {
		hooks = map[string]any{}
		out["hooks"] = hooks
	}

	for _, event := range managedEventScan(hooks) {
		var kept []any
		if groups, ok := hooks[event].([]any); ok {
			for _, g := range groups {
				if rest, ok := withoutManagedHooks(g); ok {
					kept = append(kept, rest)
				}
			}
		}
		for _, mh := range managedHooks {
			if mh.Event == event {
				kept = append(kept, buildManagedGroup(mh, wshExe))
			}
		}
		// an event left with nothing loses its key rather than becoming null/[]
		if len(kept) == 0 {
			delete(hooks, event)
			continue
		}
		hooks[event] = kept
	}
	return out
}

// isManagedStatusLine reports whether a statusLine command is arcterm's wrapper: first token's
// basename starts with "wsh" and the remainder begins with "statusline". Path/version-independent.
func isManagedStatusLine(command string) bool {
	exe, rest := splitFirstToken(command)
	if exe == "" {
		return false
	}
	if !strings.HasPrefix(strings.ToLower(filepath.Base(exe)), "wsh") {
		return false
	}
	return strings.HasPrefix(strings.TrimSpace(rest), "statusline")
}

func encodeInner(inner string) string {
	return base64.StdEncoding.EncodeToString([]byte(inner))
}

func decodeInner(b64 string) string {
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return ""
	}
	return string(data)
}

// recoverInner extracts the base64 --inner= value from a managed statusLine command, decoded
// back to the user's original command (empty string if none / unparseable).
func recoverInner(command string) string {
	_, rest := splitFirstToken(command)
	for _, f := range strings.Fields(strings.TrimSpace(rest)) {
		if strings.HasPrefix(f, "--inner=") {
			return decodeInner(strings.TrimPrefix(f, "--inner="))
		}
	}
	return ""
}

// mergeStatusLine returns a copy of existing with statusLine.command wrapped by arcterm's
// "wsh statusline --inner=<b64>", carrying the user's original command so their terminal
// statusline display is unchanged. Idempotent: re-wrapping recovers the original instead of nesting.
func mergeStatusLine(existing map[string]any, wshExe string) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	sl, _ := out["statusLine"].(map[string]any)
	if sl == nil {
		sl = map[string]any{}
	}
	inner := ""
	if cur, _ := sl["command"].(string); cur != "" {
		if isManagedStatusLine(cur) {
			inner = recoverInner(cur)
		} else {
			inner = cur
		}
	}
	sl["type"] = "command"
	sl["command"] = quotePath(wshExe) + " statusline --inner=" + encodeInner(inner)
	out["statusLine"] = sl
	return out
}

// claudeModsMinVersion is the first Claude Code build the arcterm mod was verified on. At or above it the
// mod reports usage and the statusLine wrapper is retired; below it the wrapper stays.
var claudeModsMinVersion = [3]int{2, 1, 287}

const claudeVersionTimeout = 10 * time.Second

// claudeVersionOutput is a var so tests can stand in for the installed claude.
var claudeVersionOutput = func() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), claudeVersionTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, "claude", "--version").Output()
	return string(out), err
}

var claudeVersionRe = regexp.MustCompile(`^\s*(\d+)\.(\d+)\.(\d+)`)

func parseClaudeVersion(s string) ([3]int, bool) {
	m := claudeVersionRe.FindStringSubmatch(s)
	if m == nil {
		return [3]int{}, false
	}
	var v [3]int
	for i := range v {
		n, err := strconv.Atoi(m[i+1])
		if err != nil {
			return [3]int{}, false
		}
		v[i] = n
	}
	return v, true
}

// claudeSupportsMods reports whether the installed claude loads the arcterm mod. No claude, or a version
// that does not parse, keeps the wrapper: a dark usage readout is worse than a wrapped status line.
func claudeSupportsMods() bool {
	out, err := claudeVersionOutput()
	if err != nil {
		return false
	}
	v, ok := parseClaudeVersion(out)
	if !ok {
		return false
	}
	for i := range v {
		if v[i] != claudeModsMinVersion[i] {
			return v[i] > claudeModsMinVersion[i]
		}
	}
	return true
}

// unwrapStatusLine returns a copy of existing with arcterm's statusLine wrapper removed: the user's original
// command restored, or statusLine dropped when arcterm had added it with none. A statusLine arcterm does not
// manage is left alone.
func unwrapStatusLine(existing map[string]any) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	sl, _ := out["statusLine"].(map[string]any)
	cur, _ := sl["command"].(string)
	if !isManagedStatusLine(cur) {
		return out
	}
	if inner := recoverInner(cur); inner != "" {
		sl["command"] = inner
	} else {
		delete(out, "statusLine")
	}
	return out
}

// configIsHealthy reports whether existing already carries arcterm's full managed hook set and, unless
// modsSupported (then no wrapper at all), managed statusLine, all naming wantExe — the path this
// install would write. When true the install skips its
// rewrite, so a working config is not rewritten every launch. A config naming any other binary (a
// versioned build a rebuild will delete, or one already gone) returns false and the caller rewrites it.
func configIsHealthy(existing map[string]any, wantExe string, modDirs []string, modsSupported bool) bool {
	hooks, _ := existing["hooks"].(map[string]any)
	if hooks == nil {
		return false
	}
	count := 0
	for _, event := range managedEventScan(hooks) {
		groups, _ := hooks[event].([]any)
		for _, g := range groups {
			gm, ok := g.(map[string]any)
			if !ok {
				continue
			}
			hs, _ := gm["hooks"].([]any)
			for _, h := range hs {
				hm, ok := h.(map[string]any)
				if !ok {
					continue
				}
				c, _ := hm["command"].(string)
				if !isManagedCommand(c) {
					continue
				}
				exe, rest := splitFirstToken(c)
				if exe != wantExe {
					return false
				}
				// a hook written before its async flag changed is rewritten, like one naming an old binary
				matcher, _ := gm["matcher"].(string)
				if async, _ := hm["async"].(bool); async != managedHookAsync(event, matcher, strings.TrimSpace(rest)) {
					return false
				}
				count++
			}
		}
	}
	if count != len(managedHooks) {
		return false
	}
	if !pluginDirsInclude(existing, modDirs) {
		return false
	}
	if _, set := existing["cleanupPeriodDays"]; !set {
		return false
	}
	sl, _ := existing["statusLine"].(map[string]any)
	slc, _ := sl["command"].(string)
	if modsSupported {
		return !isManagedStatusLine(slc)
	}
	if !isManagedStatusLine(slc) {
		return false
	}
	exe, _ := splitFirstToken(slc)
	return exe == wantExe
}

//go:embed opencode-plugin.js
var opencodePluginTemplate string

// opencodeLookPath is a var so tests can simulate a machine with or without opencode installed.
var opencodeLookPath = exec.LookPath

//go:embed pi-status-extension.ts
var piStatusExtensionTemplate string

//go:embed pi-tools-extension.ts
var piToolsExtensionTemplate string

//go:embed pi-tools-core-extension.ts
var piToolsCoreExtensionTemplate string

//go:embed pi-ask-extension.ts
var piAskExtensionTemplate string

//go:embed pi-ask-core-extension.ts
var piAskCoreExtensionTemplate string

//go:embed pi-prose-core-extension.ts
var piProseCoreExtensionTemplate string

//go:embed pi-simplify-gate-extension.ts
var piSimplifyGateExtensionTemplate string

//go:embed pi-simplify-gate-core-extension.ts
var piSimplifyGateCoreExtensionTemplate string

//go:embed arc-theme.json
var arcThemeTemplate string

// piLookPath is a var so tests can simulate a machine with or without pi installed.
var piLookPath = exec.LookPath

// jsonString marshals s as a JSON string literal (escapes backslashes/quotes) for substitution
// into the plugin's WSH constant.
func jsonString(s string) string {
	b, err := json.Marshal(s)
	if err != nil {
		return `""`
	}
	return string(b)
}

// installOpencodePlugin writes the Wave status plugin into opencode's global plugin directory
// (~/.config/opencode/plugins/), where opencode auto-loads every file. No-op when opencode is not
// installed. Idempotent: rewrites only when the installed copy differs (the wsh path changes when
// the app install moves), so re-running on every launch self-heals without churn.
func installOpencodePlugin(home, wshExe string) error {
	if _, err := opencodeLookPath("opencode"); err != nil {
		return nil // opencode not installed; nothing to hook
	}
	want := strings.ReplaceAll(opencodePluginTemplate, "__WSH_PATH__", jsonString(wshExe))
	dir := filepath.Join(home, ".config", "opencode", "plugins")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating %s: %w", dir, err)
	}
	path := filepath.Join(dir, "waveterm-status.js")
	if cur, err := os.ReadFile(path); err == nil && string(cur) == want {
		return nil
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(want), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("replacing %s: %w", path, err)
	}
	fmt.Printf("installed opencode status plugin into %s\n", path)
	return nil
}

// agyHooksKey is the top-level key arcterm owns in agy's hooks.json; every other key belongs to someone else.
const agyHooksKey = "arcterm"

// agyHookEntries is the value of the "arcterm" key. PreInvocation and Stop take a flat list of commands; the
// tool events take {matcher, hooks} groups. Timeouts are seconds: PreToolUse waits on a person, so its timeout
// (agyhook.HookTimeoutSeconds) is past the hook's own bound and `wsh agy-hook` always answers before agy kills it.
func agyHookEntries(wshExe string) map[string]any {
	command := func(event string, timeout int) map[string]any {
		return map[string]any{"type": "command", "command": quotePath(wshExe) + " agy-hook " + event, "timeout": timeout}
	}
	group := func(event string, timeout int) []any {
		return []any{map[string]any{"matcher": "*", "hooks": []any{command(event, timeout)}}}
	}
	return map[string]any{
		"PreInvocation": []any{command("PreInvocation", agyhook.OtherHookTimeoutSeconds)},
		"PreToolUse":    group("PreToolUse", agyhook.HookTimeoutSeconds),
		"PostToolUse":   group("PostToolUse", agyhook.OtherHookTimeoutSeconds),
		"Stop":          []any{command("Stop", agyhook.OtherHookTimeoutSeconds)},
	}
}

// installAgyHooks points agy's global hooks (~/.gemini/config/hooks.json) at `wsh agy-hook <Event>` under the
// "arcterm" key, keeping every other key. No-op until agy has run (~/.gemini/antigravity-cli exists): arcterm
// never provisions a harness the person never used. A hooks.json that is not a JSON object is an error and is
// left untouched. Idempotent: the file is written only when its content changes.
func installAgyHooks(home, wshExe string) error {
	if fi, err := os.Stat(filepath.Join(home, ".gemini", "antigravity-cli")); err != nil || !fi.IsDir() {
		return nil
	}
	path := filepath.Join(home, ".gemini", "config", "hooks.json")
	existing, err := readJSONObject(path)
	if err != nil {
		return err
	}
	existing[agyHooksKey] = agyHookEntries(wshExe)
	changed, err := writeJSONIfChanged(path, existing)
	if changed {
		fmt.Printf("installed agy (Antigravity) hooks into %s\n", path)
	}
	return err
}

// readSettingsFile reads a config file the install will read, change and write back. A missing file, or one with
// nothing in it, is no settings (nil). Any other read error is returned, so the caller never writes over a file it
// could not see: a settings.json briefly locked at launch (an editor, a sync tool, a scanner) used to read as "no
// settings" and was replaced by an arcterm-only file, losing the person's model, permissions, env and own hooks.
// A leading UTF-8 BOM is dropped: Windows PowerShell 5 writes one, and json.Unmarshal refuses it.
func readSettingsFile(path string) ([]byte, error) {
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", path, err)
	}
	b = bytes.TrimPrefix(b, []byte("\xEF\xBB\xBF"))
	if len(bytes.TrimSpace(b)) == 0 {
		return nil, nil
	}
	return b, nil
}

// readJSONObject reads a JSON config file that must hold one object; a missing or empty file is an empty object.
// Anything else is an error, and the caller leaves the file alone.
func readJSONObject(path string) (map[string]any, error) {
	b, err := readSettingsFile(path)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return map[string]any{}, nil
	}
	var doc any
	if err := json.Unmarshal(b, &doc); err != nil {
		return nil, fmt.Errorf("parsing %s: %w", path, err)
	}
	obj, ok := doc.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("%s is not a JSON object; leaving it alone", path)
	}
	return obj, nil
}

// writeJSONIfChanged writes obj as indented JSON, without HTML escaping, only when the bytes differ from the file's.
func writeJSONIfChanged(path string, obj map[string]any) (bool, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(obj); err != nil {
		return false, fmt.Errorf("encoding %s: %w", path, err)
	}
	if cur, err := os.ReadFile(path); err == nil && bytes.Equal(cur, buf.Bytes()) {
		return false, nil
	}
	if err := writeFileIfChanged(path, buf.String()); err != nil {
		return false, err
	}
	return true, nil
}

// codexHooks are the events arcterm's `wsh codex-hook` handler is written under in ~/.codex/hooks.json, with their
// timeouts in seconds. The two that fire on every tool call run in the background, so Codex never waits on them.
// Interrupt hooks get 3 seconds at most from Codex.
var codexHooks = []struct {
	Event   string
	Timeout int
	Async   bool
}{
	{Event: "SessionStart", Timeout: 10},
	{Event: "UserPromptSubmit", Timeout: 10},
	{Event: "PreToolUse", Timeout: 10, Async: true},
	{Event: "PermissionRequest", Timeout: 10},
	{Event: "PostToolUse", Timeout: 10, Async: true},
	{Event: "Stop", Timeout: 10},
	{Event: "Interrupt", Timeout: 3},
	{Event: "PreCompact", Timeout: 10},
	{Event: "PostCompact", Timeout: 10},
}

// codexHookCommand is the handler's command line. Codex on Windows runs it through cmd.exe, which fails on any
// command that starts with a quote (probed on Codex 0.162), so there the quoted path follows `& `: an empty first
// command to cmd.exe and the call operator to PowerShell. A POSIX shell takes the quoted path as it is.
func codexHookCommand(wshExe, goos string) string {
	command := quotePath(wshExe) + " codex-hook"
	if goos == "windows" {
		return "& " + command
	}
	return command
}

// isCodexManagedCommand reports whether a Codex hook command is arcterm's, whatever wsh path it names.
func isCodexManagedCommand(command string) bool {
	exe, rest := splitFirstToken(strings.TrimPrefix(strings.TrimSpace(command), "& "))
	// a Windows command names a backslash path, which filepath.Base on a Mac does not split
	exe = strings.ReplaceAll(exe, `\`, "/")
	return strings.HasPrefix(strings.ToLower(filepath.Base(exe)), "wsh") && rest == "codex-hook"
}

func codexGroupIsManaged(group any) bool {
	gm, _ := group.(map[string]any)
	hs, _ := gm["hooks"].([]any)
	for _, h := range hs {
		hm, _ := h.(map[string]any)
		if c, ok := hm["command"].(string); ok && isCodexManagedCommand(c) {
			return true
		}
	}
	return false
}

// mergeCodexHooks returns a copy of a hooks.json document with arcterm's handler under each of codexHooks' events.
// Codex trusts a handler by its place (event, group index, handler index), so an arcterm group already in an event
// is rewritten where it stands and a new one goes at the end: no other tool's group (Orca's, say) ever moves and
// loses the trust the person gave it. A second arcterm group in one event, or one under an event arcterm no longer
// manages, is removed.
func mergeCodexHooks(existing map[string]any, wshExe, goos string) map[string]any {
	out := map[string]any{}
	if b, err := json.Marshal(existing); err == nil {
		_ = json.Unmarshal(b, &out)
	}
	hooks, _ := out["hooks"].(map[string]any)
	if hooks == nil {
		hooks = map[string]any{}
		out["hooks"] = hooks
	}
	want := map[string]map[string]any{}
	for _, ch := range codexHooks {
		handler := map[string]any{"type": "command", "command": codexHookCommand(wshExe, goos), "timeout": ch.Timeout}
		if ch.Async {
			handler["async"] = true
		}
		want[ch.Event] = map[string]any{"hooks": []any{handler}}
	}
	events := make([]string, 0, len(hooks)+len(want))
	for e := range hooks {
		events = append(events, e)
	}
	for e := range want {
		if _, ok := hooks[e]; !ok {
			events = append(events, e)
		}
	}
	for _, event := range events {
		groups, _ := hooks[event].([]any)
		var kept []any
		placed := false
		for _, g := range groups {
			if !codexGroupIsManaged(g) {
				kept = append(kept, g)
				continue
			}
			if w, ok := want[event]; ok && !placed {
				kept = append(kept, w)
				placed = true
			}
		}
		if w, ok := want[event]; ok && !placed {
			kept = append(kept, w)
		}
		if len(kept) == 0 {
			delete(hooks, event)
			continue
		}
		hooks[event] = kept
	}
	return out
}

// installCodexHooks points Codex's user hooks (~/.codex/hooks.json) at `wsh codex-hook`, keeping every other hook.
// No-op until Codex has run (~/.codex exists): arcterm never provisions a harness the person never used. Codex runs
// a user hook only once the person has trusted it with /hooks; the command never changes, so that is once.
func installCodexHooks(home, wshExe string) error {
	if fi, err := os.Stat(filepath.Join(home, ".codex")); err != nil || !fi.IsDir() {
		return nil
	}
	path := filepath.Join(home, ".codex", "hooks.json")
	existing, err := readJSONObject(path)
	if err != nil {
		return err
	}
	changed, err := writeJSONIfChanged(path, mergeCodexHooks(existing, wshExe, runtime.GOOS))
	if changed {
		fmt.Printf("installed Codex hooks into %s (trust them once with /hooks in Codex)\n", path)
	}
	return err
}

// installPiStatusExtension writes the Wave status extension into pi's global extension directory
// (~/.pi/agent/extensions/), where pi auto-loads every file. No-op when pi is not installed.
// Idempotent: rewrites only when the installed copy differs (the wsh path changes when the app
// install moves), so re-running on every launch self-heals without churn. Mirrors the OpenCode
// installer: the complete quoted "__WSH_PATH__" placeholder is replaced with a JSON string literal
// of the current wsh executable path.
func installPiStatusExtension(home, wshExe string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to hook
	}
	want := strings.ReplaceAll(piStatusExtensionTemplate, `"__WSH_PATH__"`, jsonString(wshExe))
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating %s: %w", dir, err)
	}
	path := filepath.Join(dir, "waveterm-status.ts")
	if cur, err := os.ReadFile(path); err == nil && string(cur) == want {
		return nil
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(want), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("replacing %s: %w", path, err)
	}
	fmt.Printf("installed pi status extension into %s\n", path)
	return nil
}

// installPiToolsExtension writes the Wave tools + steering extension pair into pi's global
// extension directory, where pi auto-loads every file. Same contract as
// installPiStatusExtension: __WSH_PATH__ is replaced with the absolute wsh exe path.
func installPiToolsExtension(home, wshExe string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to hook
	}
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating pi extensions dir: %w", err)
	}
	tools := strings.ReplaceAll(piToolsExtensionTemplate, `"__WSH_PATH__"`, jsonString(wshExe))
	if err := os.WriteFile(filepath.Join(dir, "waveterm-tools.ts"), []byte(tools), 0o644); err != nil {
		return fmt.Errorf("writing waveterm-tools.ts: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "waveterm-tools-core.ts"), []byte(piToolsCoreExtensionTemplate), 0o644); err != nil {
		return fmt.Errorf("writing waveterm-tools-core.ts: %w", err)
	}
	return nil
}

// installPiAskExtension writes the Wave ask-bridge extension pair into pi's global extension
// directory, where pi auto-loads every file. Same contract as installPiToolsExtension:
// __WSH_PATH__ is replaced with the absolute wsh exe path on the tool file; the core module
// has no placeholder.
func installPiAskExtension(home, wshExe string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to hook
	}
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating pi extensions dir: %w", err)
	}
	tool := strings.ReplaceAll(piAskExtensionTemplate, `"__WSH_PATH__"`, jsonString(wshExe))
	if err := os.WriteFile(filepath.Join(dir, "waveterm-ask.ts"), []byte(tool), 0o644); err != nil {
		return fmt.Errorf("writing waveterm-ask.ts: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "waveterm-ask-core.ts"), []byte(piAskCoreExtensionTemplate), 0o644); err != nil {
		return fmt.Errorf("writing waveterm-ask-core.ts: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "waveterm-prose-core.ts"), []byte(piProseCoreExtensionTemplate), 0o644); err != nil {
		return fmt.Errorf("writing waveterm-prose-core.ts: %w", err)
	}
	return nil
}

// installPiSimplifyGateExtension writes the pi-simplify commit gate pair into pi's global extension
// directory, where pi auto-loads every file. Unlike the status/tools/ask pairs these templates carry
// no __WSH_PATH__ placeholder (the gate shells out to git itself), so the authored bytes embed
// verbatim. Same contract as installPiStatusExtension: skips when pi is absent, rewrites only the
// files that changed so a no-op reinstall preserves mtime.
func installPiSimplifyGateExtension(home string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to hook
	}
	dir := filepath.Join(home, ".pi", "agent", "extensions")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating pi extensions dir: %w", err)
	}
	write := func(name, want string) error {
		path := filepath.Join(dir, name)
		if cur, err := os.ReadFile(path); err == nil && string(cur) == want {
			return nil
		}
		tmp := path + ".tmp"
		if err := os.WriteFile(tmp, []byte(want), 0o644); err != nil {
			return fmt.Errorf("writing %s: %w", tmp, err)
		}
		if err := os.Rename(tmp, path); err != nil {
			return fmt.Errorf("replacing %s: %w", path, err)
		}
		return nil
	}
	if err := write("waveterm-simplify-gate.ts", piSimplifyGateExtensionTemplate); err != nil {
		return err
	}
	return write("waveterm-simplify-gate-core.ts", piSimplifyGateCoreExtensionTemplate)
}

// removeStalePiMemoryExtension deletes the waveterm-memory.ts an older arcterm installed. pi auto-loads
// every file in its extensions dir, so leaving it there keeps registering tools that shell out to a
// `wsh memory` subcommand that no longer exists. Absent file, or pi not installed, is a no-op.
func removeStalePiMemoryExtension(home string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to clean up
	}
	path := filepath.Join(home, ".pi", "agent", "extensions", "waveterm-memory.ts")
	if err := os.Remove(path); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("removing stale %s: %w", path, err)
	}
	fmt.Printf("removed stale pi memory extension %s\n", path)
	return nil
}

// installPiTheme writes the arc theme into pi's global theme directory (~/.pi/agent/themes/), where
// pi hot-reloads custom theme files. No-op when pi is not installed. Idempotent: rewrites only when
// the installed copy differs (self-heals if the user edits it away; their edits to a present file
// are respected because the rewrite compares against the authored template).
func installPiTheme(home string) error {
	if _, err := piLookPath("pi"); err != nil {
		return nil // pi not installed; nothing to hook
	}
	dir := filepath.Join(home, ".pi", "agent", "themes")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating %s: %w", dir, err)
	}
	path := filepath.Join(dir, "arc.json")
	if cur, err := os.ReadFile(path); err == nil && string(cur) == arcThemeTemplate {
		return nil
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(arcThemeTemplate), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("replacing %s: %w", path, err)
	}
	fmt.Printf("installed pi arc theme into %s\n", path)
	return nil
}

// arcPackageEntry is the settings.packages entry provisioning adds so pi loads the arc package
// (extensions/skills/prompts/themes declared in the pi manifest).
const arcPackageEntry = "git:github.com/ttqteo/arcterm"

// legacyArcPackageEntries are entries earlier builds wrote for the arc package; provisioning swaps
// them for arcPackageEntry so pi does not keep loading the upstream fork's copy beside this one.
var legacyArcPackageEntries = []string{"git:github.com/kaeltran16/waveterm"}

// mergePiSettingsDefaults writes pi settings defaults only when keys are absent: the arc theme and
// the arc package entry. provider/model/thinking defaults are deliberately not written (arc defines
// no canonical values; pi's built-ins apply on fresh installs). Never clobbers existing values.
// Returns what was installed and what was skipped for the idempotent report.
func mergePiSettingsDefaults(home string) (installed []string, skipped []string, err error) {
	path := filepath.Join(home, ".pi", "agent", "settings.json")
	settings := map[string]any{}
	b, rerr := readSettingsFile(path)
	if rerr != nil {
		return nil, nil, rerr
	}
	if b != nil {
		if uerr := json.Unmarshal(b, &settings); uerr != nil {
			return nil, nil, fmt.Errorf("parsing %s: %w", path, uerr)
		}
	}
	if _, ok := settings["theme"]; !ok {
		settings["theme"] = "arc"
		installed = append(installed, "theme")
	} else {
		skipped = append(skipped, "theme")
	}
	pkgs, _ := settings["packages"].([]any)
	kept := make([]any, 0, len(pkgs)+1)
	changed := false
	for _, p := range pkgs {
		if s, ok := p.(string); ok && slices.Contains(legacyArcPackageEntries, s) {
			changed = true
			continue
		}
		kept = append(kept, p)
	}
	if !containsString(kept, arcPackageEntry) {
		kept = append(kept, arcPackageEntry)
		changed = true
	}
	if changed {
		settings["packages"] = kept
		installed = append(installed, "packages")
	} else {
		skipped = append(skipped, "packages")
	}
	out, merr := json.MarshalIndent(settings, "", "  ")
	if merr != nil {
		return nil, nil, fmt.Errorf("encoding settings: %w", merr)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, nil, fmt.Errorf("creating %s: %w", filepath.Dir(path), err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(out, '\n'), 0o644); err != nil {
		return nil, nil, fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return nil, nil, fmt.Errorf("replacing %s: %w", path, err)
	}
	return installed, skipped, nil
}

func containsString(items []any, want string) bool {
	for _, it := range items {
		if s, ok := it.(string); ok && s == want {
			return true
		}
	}
	return false
}

// installPiKeybindings writes a minimal arc-aligned keybindings.json only when no user file exists.
// User bindings always win; the four entries mirror the known-good pi 0.84.1 ids (editor history +
// alt-screen navigation). A model-picker binding is deferred until pi's binding id is confirmed.
func installPiKeybindings(home string) (bool, error) {
	path := filepath.Join(home, ".pi", "agent", "keybindings.json")
	if _, err := os.Stat(path); err == nil {
		return false, nil // user file exists; never merge over it
	}
	content := `{
  "tui.editor.historyPrevious": "up",
  "tui.editor.historyNext": "down",
  "tui.altScreen.top": "ctrl+home",
  "tui.altScreen.bottom": "ctrl+end"
}
`
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return false, fmt.Errorf("creating %s: %w", filepath.Dir(path), err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(content), 0o644); err != nil {
		return false, fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return false, fmt.Errorf("replacing %s: %w", path, err)
	}
	fmt.Printf("installed pi arc keybindings into %s\n", path)
	return true, nil
}

var installAgentHooksCmd = &cobra.Command{
	Use:                   "install-agent-hooks",
	Short:                 "install arcterm's Claude Code hooks into ~/.claude/settings.json (idempotent)",
	Args:                  cobra.NoArgs,
	RunE:                  installAgentHooksRun,
	Hidden:                true,
	DisableFlagsInUseLine: true,
}

func init() {
	rootCmd.AddCommand(installAgentHooksCmd)
}

func installAgentHooksRun(cmd *cobra.Command, args []string) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return fmt.Errorf("resolving home dir: %w", err)
	}
	dir := wavebase.ClaudeDir(home)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("creating %s: %w", dir, err)
	}
	path := filepath.Join(dir, "settings.json")

	exe, err := os.Executable()
	if err != nil {
		return fmt.Errorf("resolving wsh path: %w", err)
	}
	wsh := resolveHookWsh(exe, home)
	modDirs := claudeModDirs(home)
	// A failed Claude step fails the install, but only once the other agents' integrations, which do not depend on
	// it, have landed. The mod files land before settings name their folders, so a mod that could not be written
	// skips the settings too: no claude launch loads a half-written mod.
	var claudeErrs []error
	modErr := installClaudeMod(home, wsh)
	if modErr != nil {
		fmt.Fprintf(os.Stderr, "skipping Claude mod and settings: %v\n", modErr)
		claudeErrs = append(claudeErrs, modErr)
	}
	if err := installClaudeAskSettings(home); err != nil {
		fmt.Fprintf(os.Stderr, "skipping Claude ask settings: %v\n", err)
		claudeErrs = append(claudeErrs, err)
	}
	if modErr == nil {
		// a settings.json that cannot be read or parsed is left as it is
		if err := installClaudeSettings(path, wsh, modDirs, retiredClaudeModDirs(home)); err != nil {
			fmt.Fprintf(os.Stderr, "skipping Claude settings: %v\n", err)
			claudeErrs = append(claudeErrs, err)
		} else if err := removeRetiredClaudeMods(home); err != nil {
			// only once settings no longer name the folders
			fmt.Fprintf(os.Stderr, "%v\n", err)
			claudeErrs = append(claudeErrs, err)
		}
	}
	claudeErr := errors.Join(claudeErrs...)
	if err := installOpencodePlugin(home, wsh); err != nil {
		return err
	}
	// a hooks.json agy's own config cannot use (malformed, unreadable) fails the install too, after pi and Codex
	agyErr := installAgyHooks(home, wsh)
	if agyErr != nil {
		fmt.Fprintf(os.Stderr, "skipping agy (Antigravity) hooks: %v\n", agyErr)
	}
	if err := installPiStatusExtension(home, wsh); err != nil {
		return err
	}
	if err := installPiToolsExtension(home, wsh); err != nil {
		return err
	}
	if err := installPiAskExtension(home, wsh); err != nil {
		return err
	}
	if err := installPiSimplifyGateExtension(home); err != nil {
		return err
	}
	if err := removeStalePiMemoryExtension(home); err != nil {
		return err
	}
	if err := installPiTheme(home); err != nil {
		return err
	}
	// settings defaults + keybindings are pi config; skip entirely when pi is absent (the extension
	// and theme installers above self-gate the same way)
	if _, perr := piLookPath("pi"); perr == nil {
		installed, skipped, err := mergePiSettingsDefaults(home)
		if err != nil {
			return err
		}
		kbInstalled, err := installPiKeybindings(home)
		if err != nil {
			return err
		}
		fmt.Printf("pi settings: installed %v, skipped %v\n", installed, skipped)
		if kbInstalled {
			fmt.Println("pi keybindings: installed (no existing file)")
		} else {
			fmt.Println("pi keybindings: skipped (user file present)")
		}
	}
	return errors.Join(claudeErr, agyErr, installCodexHooks(home, wsh))
}

// installClaudeSettings merges arcterm's hooks, status line, mod folders and cleanup period into Claude's
// settings.json at path and unlists the retired mod folders, leaving a healthy one alone.
func installClaudeSettings(path, wsh string, modDirs, retiredDirs []string) error {
	// probe first: claude --version can take seconds, and settings read before it would be written back
	// over anything saved meanwhile (a running claude, Settings > Skim)
	modsSupported := claudeSupportsMods()
	existing := map[string]any{}
	b, err := readSettingsFile(path)
	if err != nil {
		return err
	}
	if b != nil {
		if err := json.Unmarshal(b, &existing); err != nil {
			return fmt.Errorf("parsing %s: %w", path, err)
		}
	}
	if configIsHealthy(existing, wsh, modDirs, modsSupported) && !pluginDirsIncludeAny(existing, retiredDirs) {
		fmt.Printf("arcterm agent hooks already installed in %s (skipping)\n", path)
		return nil
	}
	merged := mergeAgentHooks(existing, wsh)
	if modsSupported {
		merged = unwrapStatusLine(merged)
	} else {
		merged = mergeStatusLine(merged, wsh)
	}
	merged = mergeClaudePluginDirs(dropClaudePluginDirs(merged, retiredDirs), modDirs...)
	merged = mergeClaudeCleanupPeriod(merged)
	out, err := json.MarshalIndent(merged, "", "  ")
	if err != nil {
		return fmt.Errorf("encoding settings: %w", err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(out, '\n'), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", tmp, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("replacing %s: %w", path, err)
	}
	fmt.Printf("installed arcterm agent hooks into %s\n", path)
	return nil
}
