# Agents talk to agents on another machine

**Spec:** `docs/superpowers/specs/2026-12-02-cross-machine-agents-design.md` (read its "Builder decisions" section: ports, paths, lock keys, wait, origins)
**Verify:** `node scripts/verify.mjs ./pkg/peer/... ./pkg/peerid/... ./pkg/remotemode/... ./pkg/agentmsg/... ./pkg/wshrpc/... ./cmd/wsh/... ./cmd/server/... ./skills/...`
**Check:** `go build ./... && go vet ./pkg/remotemode/... ./pkg/wshrpc/... ./cmd/wsh/... ./cmd/server/... && { test ! -d pkg/peer || go vet ./pkg/peer/... ./pkg/peerid/...; } && NODE_OPTIONS=--max-old-space-size=4096 task check:ts`

No cockpit change (spec "Cockpit"), so no Final: nothing rendered changes. The only TS change is generated types,
which Check typechecks. Check vets `pkg/peer` and `pkg/peerid` once Task 1 has created them.

Principles for every worker: simple and direct, no abstraction for one implementation, errors handled at the
boundary and never swallowed (a peer that fails is reported, never dropped from a list without its line, except the
unknown-device rule in the spec). `pkg/peer` must not import `pkg/wshrpc/wshserver` (wshserver imports it); it reaches
the roster through hooks, as `pkg/remotemode` does (`remotemode.AgentsHook`).

### Task 1: Interfaces — RPC types, `pkg/peerid`, `pkg/peer` skeleton
**Depends on:** none
**Files:** `pkg/wshrpc/wshrpctypes_peer.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshserver/wshserver_peerstub.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/peerid/peerid.go`, `pkg/peerid/peerid_test.go`, `pkg/peer/api.go`

Lands every name the other tasks share, so Tasks 2, 3 and 4 run side by side.

- `wshrpc.AgentInfo` gains `Machine string \`json:"machine,omitempty"\`` (set only on another machine's rows) and
  `Origin string \`json:"origin,omitempty"\`` (normalized git origin, set by the peer that serves the row).
- `wshrpctypes_peer.go`: `PeerCommands` interface, embedded in `WshRpcInterface` beside `RemoteCommands`:
  `PeerStatusCommand(ctx) (*PeerStatusData, error)`, `PeerOnCommand(ctx) (*PeerStatusData, error)`,
  `PeerOffCommand(ctx) (*PeerStatusData, error)`,
  `PeerAgentsListCommand(ctx, CommandPeerAgentsListData) (*CommandPeerAgentsListRtnData, error)`,
  `PeerAgentsReadCommand(ctx, CommandPeerAgentsReadData) (*CommandAgentsReadRtnData, error)`,
  `PeerAgentsSendCommand(ctx, CommandPeerAgentsSendData) (*CommandAgentsSendRtnData, error)`. Types:
  `PeerStatusData{On bool; Machine string; Serve string /* off|starting|up|down, remotemode.Tunnel* values */; LastErr string; Known []string}`,
  `CommandPeerAgentsListData{Machine string /* "" = every peer */}`,
  `PeerAgents{Machine string; Agents []AgentInfo; Err string /* set: could not be reached, Agents empty */}`,
  `CommandPeerAgentsListRtnData{Peers []PeerAgents}`, `CommandPeerAgentsReadData{Machine, Tab string}`,
  `CommandPeerAgentsSendData{Machine, Tab, Text, FromORef string}`. JSON tags lowercase like the agents types.
- `wshserver_peerstub.go`: the six `WshServer` methods returning `errors.New("not implemented")`, so the tree builds;
  Task 3 deletes this file.
- `pkg/peerid` (stdlib only, so wsh can import it): `type Addr struct{ Machine, Tab string }`;
  `ParseAddr(id string) (Addr, error)` (no `:` → local, Machine ""; split on the first `:`; Machine lowercased;
  an empty machine or tab part is an error naming the form `<machine>:<tab>`); `(a Addr) String() string`;
  `MachineName(dnsName string) string` (first label, lowercased, trailing `.` dropped);
  `MatchMachine(name, dnsName string) bool` (short or full name, case-insensitive);
  `NormalizeOrigin(url string) string`; `ReadOrigin(dir string) string` (`git -C dir remote get-url origin`, 5 s
  timeout, normalized, "" when there is none).
- `pkg/peer/api.go`: wire types `Sender{Machine, Tab, Name string}`, `SendRequest{Tab, Text string; From Sender}`,
  `ReadRequest{Tab string}`, `ListResponse{Machine string; Agents []wshrpc.AgentInfo}`; constants
  `TailnetPort = 47822`, `PathAgents = "/peer/v1/agents"`, `PathRead = "/peer/v1/read"`, `PathSend = "/peer/v1/send"`;
  hooks `ListHook func(ctx) ([]wshrpc.AgentInfo, error)`, `ReadHook func(ctx, tab string) (*wshrpc.CommandAgentsReadRtnData, error)`,
  `ReceiveHook func(ctx, SendRequest) (*wshrpc.CommandAgentsSendRtnData, error)`; `var ErrOff` ("the peer port is
  off on this machine: turn it on with wsh peer on"); and stub bodies (returning `errors.New("not implemented")` or
  zero) for the functions Task 2 implements: `Restore()`, `On() (*wshrpc.PeerStatusData, error)`,
  `Off() (*wshrpc.PeerStatusData, error)`, `Status() *wshrpc.PeerStatusData`, `SelfMachine() (string, error)`,
  `ListAll(ctx) []wshrpc.PeerAgents`, `List(ctx, machine string) (wshrpc.PeerAgents, error)`,
  `Read(ctx, machine, tab string) (*wshrpc.CommandAgentsReadRtnData, error)`,
  `Send(ctx, machine string, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error)`. Doc comments say what each
  returns; Task 2 moves bodies out of this file into its own and keeps the signatures.
- Test seams in `api.go`, which `pkg/wshrpc/wshserver` calls through and its tests replace (Task 3 runs beside
  Task 2, against these stubs): `var ListFn = List`, `var ReadFn = Read`, `var SendFn = Send`,
  `var SelfMachineFn = SelfMachine`, `var ListAllFn = ListAll`. Callers outside `pkg/peer` use only the `…Fn` vars.
- Run `task generate`; never hand-edit generated files.

Acceptance: `go test ./pkg/peerid -run 'TestParseAddr|TestNormalizeOrigin|TestMachineName'` passes with
`ParseAddr("2e6f935f")` → local; `ParseAddr("DESKTOP-WINBOX1:2e6f935f")` → `{desktop-winbox1, 2e6f935f}`;
`ParseAddr("desktop:")` and `ParseAddr(":abc")` → error; `https://github.com/example/notes.git`,
`https://GitHub.com/example/notes/`, `git@github.com:example/notes.git` and
`ssh://git@github.com/example/notes` all normalize to `github.com/example/notes`; `""` → `""`;
`MachineName("desktop-winbox1.tail1234.ts.net.")` → `desktop-winbox1`. `go build ./...` and `task check:ts`
(prefix `NODE_OPTIONS=--max-old-space-size=4096`) pass.

### Task 2: `pkg/peer` — the peer listener, serve, discovery and client
**Depends on:** Task 1 (fills the `pkg/peer/api.go` skeleton)
**Files:** `pkg/peer/api.go`, `pkg/peer/peer.go`, `pkg/peer/server.go`, `pkg/peer/client.go`, `pkg/peer/discover.go`, `pkg/peer/peer_test.go`, `pkg/peer/server_test.go`, `pkg/peer/client_test.go`, `pkg/peer/discover_test.go`, `pkg/remotemode/tailnet.go`, `pkg/remotemode/tailnet_test.go`, `pkg/remotemode/tunnel.go`, `pkg/remotemode/tunnel_test.go`, `pkg/remotemode/remote.go`

- remotemode: export the login check as `TailnetVerify(owner string) func(*http.Request) error` (rename every use,
  tests included) and add `StartServeHTTPS(path string, httpsPort, port int, onState func(state, lastErr string)) (*Tunnel, error)`;
  `StartServe` becomes `StartServeHTTPS(path, 443, port, …)`. Reuse `FindTailscale`, `ReadTailscaleSelf`.
- `peer.go`: `On` saves `{"on":true}` to `<wavebase.GetWaveDataDir()>/peer.json`, reads Self (owner login +
  machine), listens on `127.0.0.1:0`, serves the handler, starts serve on `TailnetPort`, and returns status after the
  serve reaches up or down or 15 s pass (status then says starting); `Off` stops serve and listener and saves off;
  `Restore` starts it when the file says on; `Status` reports. Turning on twice is a no-op. Keep `known` (machine
  names that answered once) in the same file. Package vars for tailscale path, status read and serve start so tests
  fake them, as remotemode does.
- `server.go`: its doc comment says the loopback listener trusts `Tailscale-User-Login`, which a local process could
  forge, as remote mode's listener does; such a process can already drive arcterm through wsh. Handler with the three paths, every request through `remotemode.TailnetVerify(owner)` → 403 with
  `{"error": …}`; wrong method → 405; body over 1 MiB → 413; hook errors → 4xx/5xx with `{"error": hookErr}`. `GET
  agents` answers `ListResponse{Machine: self, Agents: ListHook rows}`.
- `discover.go`: parse `tailscale status --json` `Peer` map (`DNSName`, `Online`, `UserID`) and keep peers with Self's
  `UserID`. Resolve a machine argument with `peerid.MatchMachine`; an unknown name errors listing the names found.
- `client.go`: `https://<DNSName>:47822<path>`, with the trailing `.` tailscale puts on `DNSName` trimmed before the
  URL, the machine name and `MatchMachine` see it; timeouts list 4 s, read 10 s, send 75 s (a sleeping target wakes
  first). Every outgoing call returns `ErrOff` while this machine's peer is off. `ListAll` probes every same-login
  peer concurrently and returns a `PeerAgents` per known or answering peer: rows get `Machine` set; a known peer that
  fails or is offline gets `Err` = `<machine> could not be reached (<reason>): it may be asleep, off, or have its peer
  port off`; an unknown peer that fails is left out; a peer that answers is added to `known`. A non-200 answer's
  `error` text is returned as is, not as unreachable.

Acceptance (`go test ./pkg/peer -run 'TestServerVerify|TestServerRoutes|TestDiscoverSameLogin|TestListAllUnreachable|TestListAllUnknownSkipped|TestClientTargetError|TestOnOffPersist' ` and
`go test ./pkg/remotemode -run 'TestTailnetVerify|TestServeKind'`):
`TestServerVerify` — no `Tailscale-User-Login` header → 403, another login → 403, the owner's login (any case) → 200;
`TestServerRoutes` — read and send call the hooks with the decoded request, a hook error comes back as its text;
`TestDiscoverSameLogin` — a fixture status with a same-login Mac, a same-login phone and another user's device keeps
the first two; `TestListAllUnreachable` — a known peer whose server is closed yields one `PeerAgents` with `Err`
naming it, in under 5 s; `TestListAllUnknownSkipped` — an unknown non-answering device yields nothing;
`TestClientTargetError` — a 404 `{"error":"tab \"x\" is not a live agent session…"}` returns that text;
`TestOnOffPersist` — on/off round-trips `peer.json`, and Restore starts only when it says on; serve args are
`serve --https=47822 http://127.0.0.1:<port>` and remote mode's stay `--https=443`. Tests use `httptest` servers
and fakes, never the real tailscale.

### Task 3: wavesrv — Peer RPCs, receiving a peer's send, boot wiring
**Depends on:** Task 1 (uses the RPC types and `pkg/peer` signatures)
**Files:** `pkg/wshrpc/wshserver/wshserver_peerstub.go`, `pkg/wshrpc/wshserver/wshserver_peer.go`, `pkg/wshrpc/wshserver/wshserver_peer_test.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg.go`, `pkg/wshrpc/wshserver/wshserver_agentmsg_test.go`, `cmd/server/main-server.go`

- Delete `wshserver_peerstub.go`; `wshserver_peer.go` implements the six methods over `pkg/peer` (Status/On/Off
  pass through; `PeerAgentsListCommand` → `peer.ListAllFn` or `peer.ListFn` when Machine is set; Read →
  `peer.ReadFn`). Every call into `pkg/peer`'s client goes through the `…Fn` seams Task 1 declares, never the
  functions directly: this task runs beside Task 2, against Task 1's stubs, and its tests replace the seams.
- Exported hook targets: `PeerAgents(ctx) ([]wshrpc.AgentInfo, error)` — the roster rows with `Origin` from
  `peerid.ReadOrigin(row.ProjectPath)`, cached per path for 5 minutes; `PeerRead(ctx, tab)` — what
  `AgentsReadCommand` returns; `PeerReceive(ctx, peer.SendRequest)`.
- In `wshserver_agentmsg.go`, factor the envelope-and-deliver half of `AgentsSendCommand` into one helper both paths
  call, taking the sender's lock key, envelope id and name. Local sends behave exactly as today.
- `PeerAgentsSendCommand`: resolve the local sender with `senderTab`; resolve the target's full tab id through
  `peer.ListFn(machine)` with `resolveAgentTab`'s prefix rules (errors name `<machine>:<tab>`); refuse when
  `agentmsg.SendBackLocked(senderBlock, machine+":"+fullTab)` with the same text as the local refusal; then
  `peer.SendFn` with `From{Machine: <peer.SelfMachineFn()>, Tab: sender.OID, Name: sender.Name}`.
- `PeerReceive`: the request already passed `TailnetVerify`, so the sender is taken as given (no `senderTab`); resolve
  the local target; envelope `agentmsg.Envelope(name, from.Machine+":"+from.Tab, text)`; lock record
  `agentmsg.NoteSent(from.Machine+":"+from.Tab, target.blockId)`; deliver with `deliverToAgent`.
- `cmd/server/main-server.go`: set `peer.ListHook/ReadHook/ReceiveHook` beside the remotemode hooks, and start
  `peer.Restore()` in a goroutine with a panic handler, skipped in a snapshot store (add `"peer.Restore"` to the
  snapshot skip list).

Acceptance (`go test ./pkg/wshrpc/wshserver -run 'TestPeerReceive|TestPeerSendLock|TestPeerAgentsOrigin|TestAgentsSend'`):
`TestPeerReceiveEnvelope` — a receive delivers `[Message from agent "<name>" (tab mac:abc…)…` to the target's block
and records the lock under `mac:<tab>`; `TestPeerSendLockAcrossMachines` — after a receive from `mac:T` to local
block B, a `PeerAgentsSendCommand` from B to `mac:T` (or a unique prefix of T) is refused, and after
`agentmsg.TurnEnded(B)` it goes through; `TestPeerAgentsOrigin` — rows carry the normalized origin of their project
and "" for a folder with none; existing `TestAgentsSend*` tests still pass unchanged. Tests set `peer.ListFn`, `peer.SendFn` and
`peer.SelfMachineFn` to fakes and restore them; none reaches the network or tailscale.

### Task 4: wsh — `<machine>:<tab>` in `wsh agents`, `wsh peer`, docs
**Depends on:** Task 1 (uses the generated client calls and `pkg/peerid`)
**Files:** `cmd/wsh/cmd/wshcmd-agents.go`, `cmd/wsh/cmd/wshcmd-agents_test.go`, `cmd/wsh/cmd/wshcmd-peer.go`, `cmd/wsh/cmd/wshcmd-peer_test.go`, `skills/runs/SKILL.md`, `CHANGELOG.md`

- `wsh peer on|off|status`: one line per field of `PeerStatusData` (on/off, this machine's name, serve state,
  serve's last error verbatim, known peers). `on` says what it opened: the tailnet port 47822, owner login only.
- `wsh agents list`: after the local rows, call `PeerAgentsListCommand` (all machines) unless it returns the off
  error, in which case print nothing extra. Keep a peer row when `--all`, or when its `Origin` equals
  `peerid.ReadOrigin(<caller's project>)` and that is not ""; others add to the hidden count. A peer row's id column is
  `<machine>:<short tab>`; `--json` rows carry `machine`. Each `PeerAgents.Err` prints as its own line after the rows.
- `send`, `read`, `wait`: `peerid.ParseAddr` the target; a local address keeps today's path byte for byte. A remote one
  goes through `PeerAgentsSendCommand` (RPC timeout 80 s), `PeerAgentsReadCommand`, and for `wait` a list func over
  `PeerAgentsListCommand{Machine}` (a `PeerAgents.Err` counts as a failed poll). Printed ids and the "read the answer
  with" hint use `<machine>:<short tab>`.
- Peer-lost tolerance: wrap the remote read/list funcs given to `agentsWait` / `agentsWaitFor` so a failed poll is
  retried and only after polls have failed for 30 s in a row (`agentsPeerLostAfter`) does the wait end with the
  spec's text: `lost <machine> while waiting: <reason>; the turn on <machine> may still be running: run 'wsh agents
  read <machine>:<tab>' once it is back`. Same injected `sleep`/`now` as the existing waits.
- `skills/runs/SKILL.md`: the `wsh agents` section gains `<machine>:<tab>`, the other machine's rows in `list`, and
  `wsh peer on` once per machine. `CHANGELOG.md`: one `Added` line in the top section, e.g. "Agents can list, read,
  message and wait on the same project's agents on your other machine over Tailscale (`wsh peer on` on each machine,
  then `wsh agents send <machine>:<tab>`)." Not big.

Acceptance (`go test ./cmd/wsh/cmd -run 'TestAgentsListPeers|TestAgentsPeerAddr|TestAgentsWaitPeerLost|TestAgentsSendLinesPeer|TestPeerStatusLines'`, and `go test ./skills`):
`TestAgentsListPeers` — with local origin `github.com/example/notes`, a peer row with that origin shows as
`desktop-winbox1:2e6f935f`, one with another origin is hidden and counted, one with no origin is hidden, `--all` shows
both, and an unreachable peer adds its line; `TestAgentsWaitPeerLost` — a remote list that fails for 31 s of fake time
ends with the "lost … may still be running" error and never with a done line, while one that fails for 20 s then
answers idle ends normally; `TestAgentsSendLinesPeer` — the hint reads `wsh agents read desktop-winbox1:2e6f935f`;
`TestPeerStatusLines` — serve's error line is printed verbatim. Existing agents tests pass unchanged.
