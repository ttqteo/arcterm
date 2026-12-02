# Agents talk to agents on another machine — design

Date: 2026-12-02. From the brainstorm `.superpowers/brainstorm/cross-machine-agents/`.

## Intent

On one machine, an agent in one project already talks to an agent in another: `wsh agents list / send / read / wait`
(`cmd/wsh/cmd/wshcmd-agents.go`, over the wshrpc commands `AgentsListCommand`, `AgentsSendCommand`,
`AgentsReadCommand`). The person wants the same across machines. Today they work on a Mac (writing) and a Windows
PC (experiments). They are the relay: they copy a prompt from the Mac agent into the Windows agent, then copy
its numbers back as screenshots. The goal is that the Mac notes agent lists, reads, prompts and waits on the Windows
notes agent itself, and the other way round.

## Goals, non-goals, anti-goals

- **Goal:** from either machine, `wsh agents list` shows the same project's agents on the other machine. `read`,
  `send` and `wait` work on them exactly as they do on local agents.
- **Non-goals:** showing the other machine's agents anywhere in the cockpit (sidebar, Sidecar, Chat); machines off the
  tailnet or reached through Cloudflare; other tailnet logins; reading the other machine's runs, councils or
  initiatives (`wsh read <machine>:<id>`).
- **Anti-goals (a failure even if it works):** a port on the tailnet that a device logged in as someone else can use;
  a `send` that silently goes nowhere when the other machine is asleep or off.

## Decisions

### Who may send (answer 1)

An agent on this machine lists, reads, sends to and waits on agents on the other machine freely, the same as on one
machine. There is no approval gate. A gate for long work stays where it is today, in the prompt's own instructions.

### Transport (answer 2, chosen by the judge's pick)

wavesrv opens a **separate peer port**, put on the tailnet with `tailscale serve`, that exposes the agents wshrpc
commands (list / read / send / wait) to peers. Auth is the `Tailscale-User-Login` header `tailscale serve` adds,
checked as `tailnetVerify` does (`pkg/remotemode/tailnet.go:20`): only the owner's login is let in. The Mac and the
Windows PC use the same login, so there is no token pairing. It does not depend on remote mode for the phone
(`pkg/remotemode`) and does not turn on any of remote mode's behavior (keep-awake, web push). It must not take over
remote mode's serve config when both are on.

Approaches considered: extending remote mode's phone API (it has transcript/send, but its POSTs are origin-locked
to the phone page, it has no list or wait, and turning it on brings the phone behavior); a peer port on the raw
tailnet IP with a pairing token; SSH and running `wsh` over there (no `WAVETERM_JWT` outside a terminal,
`cmd/wsh/cmd/wshcmd-root.go:86`); a vault-git mailbox (async, slow); Telegram relay; Wave's SSH connections
(`pkg/remote`, which runs a connserver, not another wavesrv); Claude Code's Remote Control (Claude only, no arcterm
agent state).

### Which agents show (answer 3)

`wsh agents list` shows the current project's agents on this machine **and** on the other machine. A project on two
machines counts as the same project when both have the same **git origin**. Today the notes is
`https://github.com/example/notes.git` on both, at `~/notes` and
`D:\work\notes`. `--all` shows every agent on both machines. A project with no origin matches nothing on
the other machine; `--all` still shows its agents.

### Cockpit (answer 4)

No change to the cockpit. Only agents use this, through `wsh agents`.

### Naming (confirmed proposal)

An agent on another machine is addressed as `<machine>:<tab>`, where `<machine>` is its tailnet hostname, for example
`wsh agents send desktop-winbox1:2e6f935f "…"`. `read` and `wait` take the same form. An id with no machine part means
a local agent, as today. `wsh agents list` adds a machine column, or a marker, on the other machine's rows.

**Sender and the send-back lock (Agent's call, builder question 2).** A peer `send` request carries the sender as
`<machine>:<tab>`, its block, and its name. The receiving wavesrv accepts that sender once the request has passed
`tailnetVerify`, instead of `senderTab` refusing a block that is in no local tab
(`pkg/wshrpc/wshserver/wshserver_agentmsg.go:366`). The `agentmsg.Envelope` names the sender as `<machine>:<tab>`, so
the target can reply to that id. The send-back lock works across machines with no protocol change, as long as remote
blocks are keyed as `<machine>:<block>` strings. The receiver records `NoteSent("<machine>:<senderBlock>", target)`
on its own machine. When the target later sends to `<machine>:<senderBlock>`, its own wavesrv, the same machine,
checks `SendBackLocked(target, "<machine>:<senderBlock>")`. `TurnEnded` clears it as today (`pkg/agentmsg/agentmsg.go:47-69`).

### Finding the other machine (confirmed proposal)

wavesrv reads `tailscale status`, takes the peers that are online under the same login, and probes each one's peer
port. A peer that answers is an arcterm peer. Each machine turns its peer port on with one command, once, and can
turn it off again. When the other machine is asleep, off or has no peer port, `list` still prints the local agents
plus one line saying that machine could not be reached. `send / read / wait` to it fail with a clear error and do not
hang.

**No new keep-awake (Agent's call, builder question 1).** The peer port holds no sleep. The Windows PC is set never to
sleep on AC power (`powercfg` STANDBYIDLE AC = 0, checked 2026-12-02). The Mac already holds idle sleep while an agent
is mid-turn. So a peer is normally reachable, and what's left is error handling. A `wait`, or `send --wait`, whose
peer goes away mid-wait ends with an error that says the peer was lost and that the remote turn may still be running.
It does not hang, and it does not report the turn as done. A Windows `keepawake.Holder` is out of scope here
(`pkg/keepawake/holder_other.go` is a no-op).

## Facts the design stands on

- Mac → Windows SSH over Tailscale works (`user@<windows-tailnet-ip>`, checked 2026-12-02). Reading the Windows agent's
  Claude transcript over SSH works, but only as raw files: no arcterm state and no send. That is why a real peer path
  is needed.
- `pkg/remotemode/tunnel.go` already supervises a foreground `tailscale serve` child.

## Left to the builder

- The port number and the serve path for the peer listener, and how it stays clear of remote mode's serve config.
- The name of the command that turns the peer port on and off.
- How `wait` works across the network (long poll, timeout, what happens when the peer goes away mid-wait).
- Reading each project's git origin on each machine, and normalizing https and ssh forms.
- Error text for a peer that can't be reached.
- Tests: `tailnetVerify` on the peer port (no header, wrong login, right login), project matching by origin, and
  parsing `<machine>:<tab>`.
- Windows: whether `tailscale serve` there needs elevation, and what the setup command says when it does.

## Builder decisions (2026-12-02, autonomous plan)

What "Left to the builder" leaves open, settled before the plan, each with why.

- **Ports.** wavesrv's peer listener binds `127.0.0.1` on an ephemeral port (port 0), and a foreground
  `tailscale serve --https=47822 http://127.0.0.1:<that port>` puts it on the tailnet. Why: remote mode's serve owns
  `--https=443`; a different HTTPS port is a separate serve entry, so neither takes over the other's config and turning
  one off leaves the other up. An ephemeral local port never collides with remote mode's 47821 or a dev app's
  listener. Peers are reached at `https://<peer DNS name>:47822/peer/v1/...`, the name the tailnet cert covers.
- **Paths.** `GET /peer/v1/agents`, `POST /peer/v1/read`, `POST /peer/v1/send`, JSON in and out; a refused or failed
  call answers non-200 with `{"error": "..."}` so a target's own error ("not a live agent") reads apart from "could
  not be reached".
- **Command.** `wsh peer on`, `wsh peer off`, `wsh peer status`. The on flag is kept in `<wave data dir>/peer.json`
  (no secret, so not the secretstore) and restored at launch. Outgoing peer calls also need this machine's peer port
  on: a machine that never opted in never runs `tailscale status` on a list.
- **Finding peers.** `tailscale status --json`: peers with the same `UserID` as Self. A peer that once answered on
  47822 is remembered in `peer.json` (`known`). Only a known peer that fails, or is offline in tailscale, prints the
  "could not be reached" line; an unknown device that does not answer (the person's phone, a NAS) is skipped silently,
  since otherwise every list would name every non-arcterm device. Probes run concurrently with a 4 s timeout.
- **Machine names.** `<machine>` is the first label of the peer's tailnet DNS name, lowercased
  (`desktop-winbox1`); the full DNS name is accepted too.
- **Send-back lock keys.** Remote parties are keyed `<machine>:<tab>`, not `<machine>:<block>` as the section above
  proposes: a send names its target by tab, and the sending wavesrv would otherwise need the remote tab's block to
  check the lock. Same semantics, one fewer field on the wire. The receiver records
  `NoteSent("<machine>:<senderTab>", targetBlock)`; a later send from that target to `<machine>:<senderTab>` is
  checked by its own wavesrv with `SendBackLocked(targetBlock, "<machine>:<senderTab>")`. A send to a prefix is first
  resolved to the full remote tab id through the peer's list, so the lock key is exact.
- **Wait across the network.** No long poll: `wsh agents wait` and `send --wait` keep polling as they do locally
  (5 s / 2 s), each poll a short request through the local wavesrv to the peer. A poll that fails is retried; once
  polls have failed for 30 s in a row the wait ends with: `lost <machine> while waiting: <reason>; the turn on
  <machine> may still be running: run 'wsh agents read <machine>:<tab>' once it is back`. Never reported as done.
- **Origins.** `git -C <project> remote get-url origin`, normalized to `host/owner/repo`, lowercased, `.git` and
  trailing `/` dropped, for `https://`, `ssh://git@host/…`, and scp-style `git@host:owner/repo`. The peer annotates its
  rows with `Origin`; wsh reads the caller project's origin itself. No origin matches nothing.
- **Windows elevation.** None asked for: remote mode already runs `tailscale serve` on Windows as the person. When
  serve fails, `wsh peer on` and `wsh peer status` print serve's own last line, so an access-denied reads as itself.
