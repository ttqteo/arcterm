// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"slices"
	"testing"
)

func TestOrphanServePids(t *testing.T) {
	ps := `
13793     1 /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --https=47822 http://127.0.0.1:58841
13800  4021 /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --https=47822 http://127.0.0.1:60001
13801     1 /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --https=443 http://127.0.0.1:47821
13802     1 /usr/bin/vim serve --https=47822
13803     1 /opt/homebrew/bin/tailscale serve status --https=47822x
  777     1 /usr/local/bin/tailscale serve --https=47822 http://127.0.0.1:1
`
	if got := orphanServePids(ps, 47822); !slices.Equal(got, []int{13793, 777}) {
		t.Errorf("orphans on 47822 = %v, want [13793 777]: a live Arc's serve, another port and other programs stay", got)
	}
	if got := orphanServePids(ps, 443); !slices.Equal(got, []int{13801}) {
		t.Errorf("orphans on 443 = %v, want [13801]", got)
	}
	if got := orphanServePids("", 47822); len(got) != 0 {
		t.Errorf("no ps output: %v", got)
	}
}
