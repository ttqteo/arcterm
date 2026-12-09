// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
)

// The package's only file helpers: every vault and machine file of pkg/study is read, replaced or appended to through
// these three, so a write is whole-file (temp then rename) and a failure never leaves half a file.

// readJSON parses the file at path into v. A file that is not there is os.ErrNotExist itself, so a caller tells "nothing
// yet" from a damaged file with errors.Is; a file that does not parse is an error that names the path and wraps the parse
// error.
func readJSON(path string, v any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return os.ErrNotExist
		}
		return fmt.Errorf("study: reading %s: %w", path, err)
	}
	if err := json.Unmarshal(data, v); err != nil {
		return fmt.Errorf("study: parsing %s: %w", path, err)
	}
	return nil
}

// writeJSON replaces the file at path with v, indented so a vault file that syncs through git diffs by line. It makes
// the folders, writes a temp file beside the target and renames it over (fileutil.AtomicWriteFile, which also rides out
// a reader holding the file open on Windows). A value that cannot be marshalled leaves the file as it was.
func writeJSON(path string, v any) error {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return fmt.Errorf("study: encoding %s: %w", path, err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("study: making the folder of %s: %w", path, err)
	}
	if err := fileutil.AtomicWriteFile(path, append(data, '\n'), 0o644); err != nil {
		return fmt.Errorf("study: writing %s: %w", path, err)
	}
	return nil
}

// appendLine adds v to the end of the .jsonl file at path as one line, making the file and its folders when they are
// not there. The line goes out in one write, so two appends never interleave inside a line.
func appendLine(path string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return fmt.Errorf("study: encoding a line of %s: %w", path, err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("study: making the folder of %s: %w", path, err)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("study: opening %s: %w", path, err)
	}
	if _, err := f.Write(append(data, '\n')); err != nil {
		f.Close()
		return fmt.Errorf("study: appending to %s: %w", path, err)
	}
	if err := f.Close(); err != nil {
		return fmt.Errorf("study: closing %s: %w", path, err)
	}
	return nil
}
