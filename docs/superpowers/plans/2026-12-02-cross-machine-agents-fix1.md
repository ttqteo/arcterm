# Agents talk to agents on another machine — final-stage fixes, round 1

**Spec:** `docs/superpowers/specs/2026-12-02-cross-machine-agents-design.md`

### Task 1: browser-app test stand-in Chrome is an executable file
**Depends on:** none
**Files:** `scripts/cdp/browser-app.test.mjs`

Already failing on the base, outside this goal: since 40fb584b6 `findChrome` takes only an executable file
(`isExecutableFile`), but `fakes()` writes `chrome.cjs` with the default mode, so `browser-app.mjs` stops with "no
Chrome found" before it starts anything. In `fakes()`, make the stand-in Chrome executable (`chmodSync(chrome, 0o755)`
after writing it); `browser-app.mjs` still runs a `.cjs` under node, and production code is unchanged. On Windows the
mode is ignored, so nothing changes there.

Acceptance: `npx vitest run scripts/cdp/browser-app.test.mjs` passes, the three tests "starts wavesrv, vite …",
"stops wavesrv, vite and Chrome on SIGTERM" and "says why when wavesrv exits before it is ready …" included, with no
test removed or loosened.

### Task 2: the send-back lock keys the other machine by its canonical name; wsh's peer send timeout covers the server's
**Depends on:** none
**Files:** `pkg/wshrpc/wshserver/wshserver_peer.go`, `pkg/wshrpc/wshserver/wshserver_peer_test.go`, `cmd/wsh/cmd/wshcmd-agents.go`

- `PeerAgentsSendCommand` uses `data.Machine` as typed for the lock key, but the receiver records `NoteSent` under
  the sender's short name (`peer.SelfMachine`, e.g. `mac:<tab>`), and `peer.List` also accepts the full DNS name.
  So `wsh agents send desktop-winbox1.tail1234.ts.net:<tab>` misses a lock that `desktop-winbox1:<tab>` hits. After
  `peer.ListFn`, take `machine := listed.Machine` (falling back to `data.Machine` when empty) and use it for the lock
  key, `resolveAgentTabOn`'s error names, the `listed.Err` error and the `SendFn` call.
- `agentsPeerSendTimeoutMs` in `cmd/wsh/cmd/wshcmd-agents.go` goes from 80 s to 110 s: the server can spend two
  tailscale status reads (10 s each), the 4 s list and `peer.Send`'s own 75 s, so a slow wake could be delivered and
  still reach the sender as an RPC timeout. The comment beside it says that sum.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestPeerSendLock|TestPeerReceive'` passes, with a new case in
`TestPeerSendLockAcrossMachines` where `ListFn` answers `PeerAgents{Machine: "mac", …}` for a send addressed to
`mac.tail1234.ts.net:<tab>` while `mac:<tab>` is locked, and the send is refused with the lock text (and goes through
after `agentmsg.TurnEnded`). `go build ./cmd/wsh/...` passes.
