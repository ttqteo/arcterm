// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
)

const gitTimeout = 30 * time.Second

// runGit runs `git -C dir args...` and returns its trimmed stdout. Git's messages are pinned to
// English, so a caller can tell one failure from another whatever the user's locale.
func runGit(dir string, args ...string) (string, error) {
	return runGitStdin(dir, "", args...)
}

// runGitStdin is runGit with stdin fed to the command, for the batch commands that read their input there.
func runGitStdin(dir, stdin string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), gitTimeout)
	defer cancel()
	cmd := gitexec.Command(ctx, append([]string{"-C", dir}, args...)...)
	// gettext reads LANGUAGE before the LC_* variables unless the locale is C, so set both
	cmd.Env = append(os.Environ(), "LC_ALL=C", "LANGUAGE=C")
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("git -C %s %s: %w: %s", dir, strings.Join(args, " "), err, strings.TrimSpace(stderr.String()))
	}
	return strings.TrimSpace(string(out)), nil
}
