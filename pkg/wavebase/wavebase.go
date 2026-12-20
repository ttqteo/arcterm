// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wavebase

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
)

// set by main-server.go
var WaveVersion = "0.0.0"
var BuildTime = "0"

const (
	WaveConfigHomeEnvVar        = "WAVETERM_CONFIG_HOME"
	WaveDataHomeEnvVar          = "WAVETERM_DATA_HOME"
	WaveAppPathVarName          = "WAVETERM_APP_PATH"
	WaveAppResourcesPathVarName = "WAVETERM_RESOURCES_PATH"
	WaveDevVarName              = "WAVETERM_DEV"
	WaveDevViteVarName          = "WAVETERM_DEV_VITE"
	WaveWshForceUpdateVarName   = "WAVETERM_WSHFORCEUPDATE"
	WaveNoConfirmQuitVarName    = "WAVETERM_NOCONFIRMQUIT"
	// set on a dev app beside the user's own (the final stage's, task dev:browser): it touches nothing outside its store
	NoGlobalInstallVarName = "ARC_DEV_NO_GLOBAL_INSTALL"
	// set on wavesrv by a debug Tauri build and by scripts/cdp/browser-app.mjs: it lets dev-only RPCs (the scenario
	// fixtures) tell a dev app from a packaged one. Narrower than WAVETERM_DEV, which also turns on the Electron-era dev
	// paths (IsDevMode), and unlike NoGlobalInstall the person's own `task dev` has it
	DevAppVarName = "ARC_DEV_APP"
	// marks a wavesrv running on a copy of the user's packaged store (scripts/cdp/snapshot-dev.mjs). The copy holds live
	// runs and agents whose cwds are real checkouts, so nothing it does may reach them, the vault remote or the harness homes
	ArcSnapshotVarName = "ARC_SNAPSHOT"
	// set to the tool id in a service's process (pkg/services BlockMeta): a Claude a service runs inherits the service
	// block's WAVETERM_BLOCKID, and must not report into it as if the service were an agent (wsh agent-hook skips it)
	ArcServiceVarName = "ARC_SERVICE"

	WaveJwtTokenVarName  = "WAVETERM_JWT"
	WaveSwapTokenVarName = "WAVETERM_SWAPTOKEN"
)

const (
	BlockFile_Term  = "term"            // used for main pty output
	BlockFile_Cache = "cache:term:full" // for cached block
	BlockFile_Env   = "env"
)

const NeedJwtConst = "NEED-JWT"

var ConfigHome_VarCache string       // caches WAVETERM_CONFIG_HOME
var DataHome_VarCache string         // caches WAVETERM_DATA_HOME
var AppPath_VarCache string          // caches WAVETERM_APP_PATH
var AppResourcesPath_VarCache string // caches WAVETERM_RESOURCES_PATH
var Dev_VarCache string              // caches WAVETERM_DEV
var NoGlobalInstall_VarCache bool    // caches ARC_DEV_NO_GLOBAL_INSTALL
var DevApp_VarCache bool             // caches ARC_DEV_APP
var Snapshot_VarCache bool           // caches ARC_SNAPSHOT

const WaveLockFile = "wave.lock"
const DomainSocketBaseName = "wave.sock"
const RemoteDomainSocketBaseName = "wave-remote.sock"
const WaveDBDir = "db"
const ConfigDir = "config"
const RemoteWaveHomeDirName = ".waveterm"
const RemoteWshBinDirName = "bin"
const RemoteFullWshBinPath = "~/.waveterm/bin/wsh"
const RemoteFullDomainSocketPath = "~/.waveterm/wave-remote.sock"

const AppPathBinDir = "bin"

var baseLock = &sync.Mutex{}
var ensureDirCache = map[string]bool{}

var waveCachesDirOnce = &sync.Once{}
var waveCachesDir string

var SupportedWshBinaries = map[string]bool{
	"darwin-x64":    true,
	"darwin-arm64":  true,
	"linux-x64":     true,
	"linux-arm64":   true,
	"windows-x64":   true,
	"windows-arm64": true,
}

type FDLock interface {
	Close() error
}

func CacheAndRemoveEnvVars() error {
	ConfigHome_VarCache = os.Getenv(WaveConfigHomeEnvVar)
	if ConfigHome_VarCache == "" {
		return fmt.Errorf(WaveConfigHomeEnvVar + " not set")
	}
	os.Unsetenv(WaveConfigHomeEnvVar)
	DataHome_VarCache = os.Getenv(WaveDataHomeEnvVar)
	if DataHome_VarCache == "" {
		return fmt.Errorf("%s not set", WaveDataHomeEnvVar)
	}
	os.Unsetenv(WaveDataHomeEnvVar)
	AppPath_VarCache = os.Getenv(WaveAppPathVarName)
	os.Unsetenv(WaveAppPathVarName)
	AppResourcesPath_VarCache = os.Getenv(WaveAppResourcesPathVarName)
	os.Unsetenv(WaveAppResourcesPathVarName)
	Dev_VarCache = os.Getenv(WaveDevVarName)
	os.Unsetenv(WaveDevVarName)
	os.Unsetenv(WaveDevViteVarName)
	os.Unsetenv(WaveNoConfirmQuitVarName)
	NoGlobalInstall_VarCache = os.Getenv(NoGlobalInstallVarName) != ""
	os.Unsetenv(NoGlobalInstallVarName)
	// removed too, so a shell or agent started from the dev app does not carry it into a packaged app of its own
	DevApp_VarCache = os.Getenv(DevAppVarName) != ""
	os.Unsetenv(DevAppVarName)
	// removed like the rest, so a shell or agent started from a snapshot app does not carry it into a dev app of its own
	Snapshot_VarCache = os.Getenv(ArcSnapshotVarName) == "1"
	os.Unsetenv(ArcSnapshotVarName)
	return nil
}

func IsDevMode() bool {
	return Dev_VarCache != ""
}

// IsDevApp is whether the host told this wavesrv it runs in a dev app (ARC_DEV_APP): a debug Tauri build, or the
// browser app the final stage starts. A packaged build never sets it.
func IsDevApp() bool {
	return DevApp_VarCache
}

// NoGlobalInstall is a dev app that leaves the user's global state alone: it keeps its vault in its own data dir
// and writes no harness's steering or skills.
func NoGlobalInstall() bool {
	return NoGlobalInstall_VarCache
}

// IsSnapshot is whether this wavesrv runs on a copy of the packaged store (ARC_SNAPSHOT=1, set by
// scripts/cdp/snapshot-dev.mjs). Boot work that reaches outside the copy stays off (cmd/server snapshotSkips), and
// blockcontroller starts processes only inside SnapshotScratchDir.
func IsSnapshot() bool {
	return Snapshot_VarCache
}

// SnapshotScratchDir is the one place a snapshot app may start processes: the snapshot base's scratch dir, beside the
// data dir.
func SnapshotScratchDir() string {
	return filepath.Join(filepath.Dir(GetWaveDataDir()), "scratch")
}

func GetWaveAppPath() string {
	return AppPath_VarCache
}

func GetWaveDataDir() string {
	return DataHome_VarCache
}

func GetWaveConfigDir() string {
	return ConfigHome_VarCache
}

func GetWaveAppBinPath() string {
	return filepath.Join(GetWaveAppPath(), AppPathBinDir)
}

func GetHomeDir() string {
	homeVar, err := os.UserHomeDir()
	if err != nil {
		return "/"
	}
	return homeVar
}

// ClaudeConfigEnvVar is Claude Code's own setting for where it keeps its config, sessions and memory in place of
// ~/.claude. The final stage sets it on its dev app (scripts/cdp/final-verify.mjs), so the app lists, resumes and
// counts only its store's sessions and a claude it starts writes there too.
const ClaudeConfigEnvVar = "CLAUDE_CONFIG_DIR"

// ClaudeDir is the Claude Code config dir of the user whose home is home: CLAUDE_CONFIG_DIR when set, else
// home/.claude. Everything Claude Code keeps per user lives under it (projects/, settings.json, CLAUDE.md, skills/,
// plugins/, history.jsonl, jobs/). Not .claude.json: that one sits in the home, or inside CLAUDE_CONFIG_DIR when set.
func ClaudeDir(home string) string {
	if dir := os.Getenv(ClaudeConfigEnvVar); dir != "" {
		return dir
	}
	return filepath.Join(home, ".claude")
}

// ClaudeConfigDir is ClaudeDir of this process's user.
func ClaudeConfigDir() string {
	return ClaudeDir(GetHomeDir())
}

func ExpandHomeDir(pathStr string) (string, error) {
	if pathStr != "~" && !strings.HasPrefix(pathStr, "~/") && (!strings.HasPrefix(pathStr, `~\`) || runtime.GOOS != "windows") {
		return filepath.Clean(pathStr), nil
	}
	homeDir := GetHomeDir()
	if pathStr == "~" {
		return homeDir, nil
	}
	expandedPath := filepath.Clean(filepath.Join(homeDir, pathStr[2:]))
	absPath, err := filepath.Abs(filepath.Join(homeDir, expandedPath))
	if err != nil || !strings.HasPrefix(absPath, homeDir) {
		return "", fmt.Errorf("potential path traversal detected for path %s", pathStr)
	}
	return expandedPath, nil
}

func ExpandHomeDirSafe(pathStr string) string {
	path, _ := ExpandHomeDir(pathStr)
	return path
}

func ReplaceHomeDir(pathStr string) string {
	homeDir := GetHomeDir()
	if pathStr == homeDir {
		return "~"
	}
	if strings.HasPrefix(pathStr, homeDir+"/") {
		return "~" + pathStr[len(homeDir):]
	}
	return pathStr
}

func GetDomainSocketName() string {
	return filepath.Join(GetWaveDataDir(), DomainSocketBaseName)
}

func EnsureWaveDataDir() error {
	return CacheEnsureDir(GetWaveDataDir(), "wavehome", 0700, "wave home directory")
}

func EnsureWaveDBDir() error {
	return CacheEnsureDir(filepath.Join(GetWaveDataDir(), WaveDBDir), "wavedb", 0700, "wave db directory")
}

func EnsureWaveConfigDir() error {
	return CacheEnsureDir(GetWaveConfigDir(), "waveconfig", 0700, "wave config directory")
}

func resolveWaveCachesDir() string {
	var cacheDir string
	appBundle := "waveterm"
	if IsDevMode() {
		appBundle = "waveterm-dev"
	}

	switch runtime.GOOS {
	case "darwin":
		homeDir := GetHomeDir()
		cacheDir = filepath.Join(homeDir, "Library", "Caches", appBundle)
	case "linux":
		xdgCache := os.Getenv("XDG_CACHE_HOME")
		if xdgCache != "" {
			cacheDir = filepath.Join(xdgCache, appBundle)
		} else {
			homeDir := GetHomeDir()
			cacheDir = filepath.Join(homeDir, ".cache", appBundle)
		}
	case "windows":
		localAppData := os.Getenv("LOCALAPPDATA")
		if localAppData != "" {
			cacheDir = filepath.Join(localAppData, appBundle, "Cache")
		}
	}

	if cacheDir == "" {
		tmpDir := os.TempDir()
		cacheDir = filepath.Join(tmpDir, appBundle)
	}

	return cacheDir
}

func GetWaveCachesDir() string {
	waveCachesDirOnce.Do(func() {
		waveCachesDir = resolveWaveCachesDir()
	})
	return waveCachesDir
}

func EnsureWaveCachesDir() error {
	return CacheEnsureDir(GetWaveCachesDir(), "wavecaches", 0700, "wave caches directory")
}

const headlessAgentDirName = "headless"

// GetHeadlessAgentDir is the fixed working directory for the headless `claude -p` passes the backend
// spawns itself (memory distill/garden). They must not inherit wavesrv's cwd: the
// agent CLI files every transcript under a slug of its process cwd, so an inherited cwd invents a
// project out of whatever directory wavesrv happens to run in and buries real sessions under
// maintenance runs. One fixed directory lets the transcript scanners prune it wholesale — see
// agentobserve.HeadlessAgentSlug.
func GetHeadlessAgentDir() string {
	return filepath.Join(GetWaveDataDir(), headlessAgentDirName)
}

// HeadlessAgentCwd returns GetHeadlessAgentDir for use as exec.Cmd.Dir, creating it on first use.
// It returns "" when the directory can't be created, which means "inherit" to exec — only transcript
// hygiene is lost that way, so it must not block the pass itself.
func HeadlessAgentCwd() string {
	dir := GetHeadlessAgentDir()
	if err := CacheEnsureDir(dir, "headlessagent", 0700, "headless agent working directory"); err != nil {
		log.Printf("wavebase: cannot create headless agent dir, inheriting cwd: %v\n", err)
		return ""
	}
	return dir
}

func CacheEnsureDir(dirName string, cacheKey string, perm os.FileMode, dirDesc string) error {
	baseLock.Lock()
	ok := ensureDirCache[cacheKey]
	baseLock.Unlock()
	if ok {
		return nil
	}
	err := TryMkdirs(dirName, perm, dirDesc)
	if err != nil {
		return err
	}
	baseLock.Lock()
	ensureDirCache[cacheKey] = true
	baseLock.Unlock()
	return nil
}

func TryMkdirs(dirName string, perm os.FileMode, dirDesc string) error {
	info, err := os.Stat(dirName)
	if errors.Is(err, fs.ErrNotExist) {
		err = os.MkdirAll(dirName, perm)
		if err != nil {
			return fmt.Errorf("cannot make %s %q: %w", dirDesc, dirName, err)
		}
		info, err = os.Stat(dirName)
	}
	if err != nil {
		return fmt.Errorf("error trying to stat %s: %w", dirDesc, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("%s %q must be a directory", dirDesc, dirName)
	}
	return nil
}

func listValidLangs(ctx context.Context) []string {
	out, err := exec.CommandContext(ctx, "locale", "-a").CombinedOutput()
	if err != nil {
		log.Printf("error running 'locale -a': %s\n", err)
		return []string{}
	}
	// don't bother with CRLF line endings
	// this command doesn't work on windows
	return strings.Split(string(out), "\n")
}

var osLangOnce = &sync.Once{}
var osLang string

func determineLang() string {
	defaultLang := "en_US.UTF-8"
	ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelFn()
	if runtime.GOOS == "darwin" {
		out, err := exec.CommandContext(ctx, "defaults", "read", "-g", "AppleLocale").CombinedOutput()
		if err != nil {
			log.Printf("error executing 'defaults read -g AppleLocale', will use default 'en_US.UTF-8': %v\n", err)
			return defaultLang
		}
		strOut := string(out)
		truncOut := strings.Split(strOut, "@")[0]
		preferredLang := strings.TrimSpace(truncOut) + ".UTF-8"
		validLangs := listValidLangs(ctx)

		if !utilfn.ContainsStr(validLangs, preferredLang) {
			log.Printf("unable to use desired lang %s, will use default 'en_US.UTF-8'\n", preferredLang)
			return defaultLang
		}

		return preferredLang
	} else {
		// this is specifically to get the wavesrv LANG so waveshell
		// on a remote uses the same LANG
		return os.Getenv("LANG")
	}
}

func DetermineLang() string {
	osLangOnce.Do(func() {
		osLang = determineLang()
	})
	return osLang
}

var releaseRegex = regexp.MustCompile(`^(\d+\.\d+\.\d+)`)
var osReleaseOnce = &sync.Once{}
var osRelease string

var systemSummaryOnce = &sync.Once{}
var systemSummary string

func GetSystemSummary() string {
	systemSummaryOnce.Do(func() {
		ctx, cancelFn := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancelFn()
		systemSummary = getSystemSummary(ctx)
	})
	return systemSummary
}

func getSystemSummary(ctx context.Context) string {
	osName := runtime.GOOS

	switch osName {
	case "darwin":
		out, _ := exec.CommandContext(ctx, "sw_vers", "-productVersion").Output()
		return fmt.Sprintf("macOS %s (%s)", strings.TrimSpace(string(out)), runtime.GOARCH)
	case "linux":
		// Read /etc/os-release directly (standard location since 2012)
		data, err := os.ReadFile("/etc/os-release")
		var prettyName string
		if err == nil {
			for _, line := range strings.Split(string(data), "\n") {
				line = strings.TrimSpace(line)
				if strings.HasPrefix(line, "PRETTY_NAME=") {
					prettyName = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), "\"")
					break
				}
			}
		}
		if prettyName == "" {
			prettyName = "Linux"
		} else if !strings.Contains(strings.ToLower(prettyName), "linux") {
			prettyName = "Linux " + prettyName
		}
		return fmt.Sprintf("%s (%s)", prettyName, runtime.GOARCH)
	case "windows":
		var details string
		out, err := exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_OperatingSystem).Caption").Output()
		if err == nil && len(out) > 0 {
			details = strings.TrimSpace(string(out))
		} else {
			details = "Windows"
		}
		return fmt.Sprintf("%s (%s)", details, runtime.GOARCH)
	default:
		return fmt.Sprintf("%s (%s)", runtime.GOOS, runtime.GOARCH)
	}
}
