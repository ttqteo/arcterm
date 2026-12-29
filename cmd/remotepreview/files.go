// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

// The folder every agent of the preview works in, for the chat's Changes and Files tabs. fx-vault-sync has nothing
// uncommitted, and fx-siem-deploy's folder is not known, so its tabs show the refusal.

const (
	cleanTab    = "fx-vault-sync"
	noFolderTab = "fx-siem-deploy"

	noFolderReason = "its folder is not known yet"

	// longLines is a file longer than what the page draws at once (filesmodel.js FILE_LINES)
	longFile  = "docs/long.txt"
	longLines = 1200

	fixtureIgnored = 2 // what git ignores at the top of the folder
)

const handlerPatch = `diff --git a/pkg/remotemode/handler.go b/pkg/remotemode/handler.go
--- a/pkg/remotemode/handler.go
+++ b/pkg/remotemode/handler.go
@@ -90,5 +90,6 @@ const handlerUnsupported = "Not supported on this computer"

-// keeps an open stream alive
-var remoteStreamHeartbeat = 100 * time.Second
+// keeps an open stream under cloudflared's 100 s idle cut
+var remoteStreamHeartbeat = 25 * time.Second
+

 type handlerTextBody struct {
@@ -254,3 +255,4 @@ func (d Deps) handleStream(w http.ResponseWriter, r *http.Request) {
 	beat := time.NewTicker(remoteStreamHeartbeat)
+	defer beat.Stop()
 	for {
 		select {
`

const notesPatch = `diff --git a/docs/phone-notes.md b/docs/phone-notes.md
new file mode 100644
--- /dev/null
+++ b/docs/phone-notes.md
@@ -0,0 +1,2 @@
+# Phone notes
+The stream sends a comment line every 25 s.
`

const iconPatch = `diff --git a/web/icon.png b/web/icon.png
Binary files a/web/icon.png and b/web/icon.png differ
`

var fixturePatches = map[string]string{
	"pkg/remotemode/handler.go": handlerPatch,
	"docs/phone-notes.md":       notesPatch,
	"web/icon.png":              iconPatch,
}

// fixtureFiles is the folder's files by path; an empty text is a binary file.
var fixtureFiles = map[string]string{
	".gitignore":                     "node_modules/\n.env\n",
	"README.md":                      "# waveterm\n\nThe folder the preview's agents work in.\n",
	"docs/phone-notes.md":            "# Phone notes\nThe stream sends a comment line every 25 s.\n",
	longFile:                         strings.Repeat("a line of a long file\n", longLines),
	"pkg/remotemode/handler.go":      "package remotemode\n\nimport \"time\"\n\n// keeps an open stream under cloudflared's 100 s idle cut\nvar remoteStreamHeartbeat = 25 * time.Second\n",
	"pkg/remotemode/handler_test.go": "package remotemode\n",
	"web/icon.png":                   "",
}

// readFolderOf is the start of every read: the agent must be there, its folder known, and the read is recorded.
func (p *preview) readFolderOf(tab, what, path string) error {
	if _, err := p.lookup(tab); err != nil {
		return err
	}
	p.record("read", struct {
		Tab  string `json:"tab"`
		What string `json:"what"`
		Path string `json:"path"`
	}{tab, what, path})
	if tab == noFolderTab {
		return fmt.Errorf("%w: %s", remotemode.ErrWrongState, noFolderReason)
	}
	return nil
}

func (p *preview) changes(_ context.Context, tab string) (remotemode.AgentChanges, error) {
	if err := p.readFolderOf(tab, "changes", ""); err != nil {
		return remotemode.AgentChanges{}, err
	}
	ch := remotemode.AgentChanges{IsRepo: true, Branch: "main"}
	if tab != cleanTab {
		ch.StatusZ = " M pkg/remotemode/handler.go\x00 M web/icon.png\x00?? docs/phone-notes.md\x00"
		ch.Numstat = "4\t2\tpkg/remotemode/handler.go\n-\t-\tweb/icon.png\n2\t0\tdocs/phone-notes.md\n"
	}
	return ch, nil
}

func (p *preview) diff(_ context.Context, tab, path string) (remotemode.AgentDiff, error) {
	if err := p.readFolderOf(tab, "diff", path); err != nil {
		return remotemode.AgentDiff{}, err
	}
	return remotemode.AgentDiff{Patch: fixturePatches[path]}, nil
}

func (p *preview) folder(_ context.Context, tab, path string) (remotemode.AgentFolder, error) {
	if err := p.readFolderOf(tab, "folder", path); err != nil {
		return remotemode.AgentFolder{}, err
	}
	prefix := ""
	if path != "" {
		prefix = path + "/"
	}
	out := remotemode.AgentFolder{Folders: []string{}, Files: []string{}}
	for file := range fixtureFiles {
		rest, ok := strings.CutPrefix(file, prefix)
		if !ok {
			continue
		}
		if name, _, deeper := strings.Cut(rest, "/"); !deeper {
			out.Files = append(out.Files, name)
		} else if !slices.Contains(out.Folders, name) {
			out.Folders = append(out.Folders, name)
		}
	}
	slices.Sort(out.Folders)
	slices.Sort(out.Files)
	out.Missing = len(out.Folders)+len(out.Files) == 0
	if path == "" {
		out.Ignored = fixtureIgnored
	}
	return out, nil
}

func (p *preview) file(_ context.Context, tab, path string) (remotemode.AgentFile, error) {
	if err := p.readFolderOf(tab, "file", path); err != nil {
		return remotemode.AgentFile{}, err
	}
	text, ok := fixtureFiles[path]
	return remotemode.AgentFile{Text: text, Size: int64(max(len(text), 1727)), Binary: ok && text == "", Missing: !ok}, nil
}
