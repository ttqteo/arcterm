// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"bytes"
	"fmt"
	"log"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/util/jobobject"
)

// tunnel states, as RemoteStatusData.Tunnel reports them
const (
	TunnelOff      = "off"
	TunnelStarting = "starting"
	TunnelUp       = "up"
	TunnelDown     = "down"
)

const (
	tunnelTokenEnv         = "TUNNEL_TOKEN"
	tunnelRegisteredMarker = "Registered tunnel connection"
	tunnelErrLevel         = "ERR"
	tunnelRedacted         = "[redacted]"
	// a line longer than this is logged in pieces rather than buffered without bound
	tunnelMaxLine = 64 * 1024
	// bounds Wait when something the child started still holds its output pipe
	tunnelWaitDelay = 5 * time.Second
)

// package vars so tests can run the fake cloudflared through the test binary and shrink the backoff
var (
	tunnelArgs         = []string{"tunnel", "--no-autoupdate", "run"}
	tunnelBackoffStart = time.Second
	tunnelBackoffMax   = time.Minute
	tunnelBackoffReset = 5 * time.Minute
)

const (
	// what `tailscale serve` prints in the foreground once the address is live, and the line it ends with
	serveAvailableMarker = "Available within your tailnet"
	serveCtrlCMarker     = "Press Ctrl+C to exit"
	// a serve that tailscale has not enabled for the tailnet prints a link to enable it, then waits
	serveEnableLink = "https://login.tailscale.com/"
)

// tunnelKind is what differs between the programs a Tunnel can supervise.
type tunnelKind struct {
	// name is the program as the log and the exit reasons name it
	name string
	args []string
	env  []string
	// secret is redacted from every logged line
	secret string
	isUp   func(line string) bool
	isErr  func(line string) bool
	// notice turns a line into a message reported while starting, "" for none
	notice func(line string) string
	// httpsPort is a serve's HTTPS port, whose leftover serves from a dead Arc are ended before it starts; 0 for none
	httpsPort int
}

func cloudflaredKind(token string) tunnelKind {
	return tunnelKind{
		name:   "cloudflared",
		args:   tunnelArgs,
		env:    []string{tunnelTokenEnv + "=" + token},
		secret: token,
		isUp:   func(line string) bool { return strings.Contains(line, tunnelRegisteredMarker) },
		isErr:  tunnelIsErrLine,
	}
}

// serveKind runs `tailscale serve` in the foreground, so the serve config lives only as long as the
// child: tailscaled drops it when the CLI's session ends, which a kill ends too.
func serveKind(httpsPort, port int) tunnelKind {
	return tunnelKind{
		name:      "tailscale serve",
		env:       []string{TailscaleCLIEnv},
		httpsPort: httpsPort,
		args:      []string{"serve", fmt.Sprintf("--https=%d", httpsPort), fmt.Sprintf("http://127.0.0.1:%d", port)},
		isUp: func(line string) bool {
			return strings.Contains(line, serveAvailableMarker) || strings.Contains(line, serveCtrlCMarker)
		},
		// tailscale prints few lines, and the last one before an exit is the reason
		isErr: func(string) bool { return true },
		notice: func(line string) string {
			if i := strings.Index(line, serveEnableLink); i >= 0 {
				return "Serve is not enabled on your tailnet: enable it at " + strings.TrimSpace(line[i:])
			}
			return ""
		},
	}
}

// Tunnel supervises one tunnel child (cloudflared, or tailscale serve), restarting it with a backoff
// until Stop.
type Tunnel struct {
	path    string
	kind    tunnelKind
	onState func(state, lastErr string)
	stopCh  chan struct{}
	done    chan struct{}
	once    sync.Once

	mu      sync.Mutex
	stopped bool
	cmd     *exec.Cmd
	job     uintptr
}

// StartTunnel runs `<path> tunnel --no-autoupdate run` with the token in TUNNEL_TOKEN, never in
// the arguments. onState calls never overlap; the last one, from Stop, is TunnelOff. An error means
// the first launch failed and nothing is left running.
func StartTunnel(path, token string, onState func(state, lastErr string)) (*Tunnel, error) {
	return startTunnel(path, cloudflaredKind(token), onState)
}

// StartServe runs `<path> serve --https=443 http://127.0.0.1:<port>` in the foreground: the phone
// listener on this tailnet's HTTPS address, reachable only by devices in the tailnet.
func StartServe(path string, port int, onState func(state, lastErr string)) (*Tunnel, error) {
	return StartServeHTTPS(path, 443, port, onState)
}

// StartServeHTTPS is StartServe on another HTTPS port, a serve entry of its own: it neither takes over the
// config of a serve on 443 nor ends it when stopped (the peer listener uses it).
func StartServeHTTPS(path string, httpsPort, port int, onState func(state, lastErr string)) (*Tunnel, error) {
	return startTunnel(path, serveKind(httpsPort, port), onState)
}

func startTunnel(path string, kind tunnelKind, onState func(state, lastErr string)) (*Tunnel, error) {
	t := &Tunnel{
		path:    path,
		kind:    kind,
		onState: onState,
		stopCh:  make(chan struct{}),
		done:    make(chan struct{}),
	}
	if kind.httpsPort != 0 {
		reapOrphanServes(kind.httpsPort)
	}
	out, err := t.launch()
	if err != nil {
		return nil, err
	}
	go t.supervise(out)
	return t, nil
}

// Stop kills cloudflared, ends the restarts, and reports TunnelOff once it is gone.
func (t *Tunnel) Stop() {
	t.once.Do(func() {
		t.mu.Lock()
		t.stopped = true
		t.killLocked()
		t.mu.Unlock()
		close(t.stopCh)
		<-t.done
		t.onState(TunnelOff, "")
	})
}

func (t *Tunnel) killLocked() {
	if t.job != 0 {
		jobobject.KillTree(t.job)
	} else if t.cmd != nil && t.cmd.Process != nil {
		t.cmd.Process.Kill()
	}
}

// launch reports starting and starts one cloudflared; nil out with a nil error means Stop came first.
// onState runs outside mu so a callback that takes its owner's lock cannot deadlock against Stop.
func (t *Tunnel) launch() (*tunnelOutput, error) {
	if t.isStopped() {
		return nil, nil
	}
	t.onState(TunnelStarting, "")
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.stopped {
		return nil, nil
	}
	out := &tunnelOutput{tunnel: t}
	cmd := exec.Command(t.path, t.kind.args...)
	cmd.Env = append(os.Environ(), t.kind.env...)
	cmd.Stdout = out
	cmd.Stderr = out
	cmd.WaitDelay = tunnelWaitDelay
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("starting %s: %w", t.kind.name, err)
	}
	job, err := jobobject.Attach(cmd.Process)
	if err != nil {
		log.Printf("remotemode: %s pid %d has no job object, it may outlive Arc: %v", t.kind.name, cmd.Process.Pid, err)
	}
	t.cmd, t.job, out.cmd = cmd, job, cmd
	return out, nil
}

func (t *Tunnel) supervise(out *tunnelOutput) {
	defer close(t.done)
	var delay time.Duration
	for out != nil {
		lastErr, upFor := t.wait(out)
		out = t.restart(&delay, lastErr, upFor)
	}
}

// restart reports the exit, waits out the backoff and relaunches, retrying a launch that fails;
// nil means Stop came first.
func (t *Tunnel) restart(delay *time.Duration, lastErr string, upFor time.Duration) *tunnelOutput {
	for {
		if t.isStopped() {
			return nil
		}
		t.onState(TunnelDown, lastErr)
		*delay = tunnelNextBackoff(*delay, upFor)
		select {
		case <-t.stopCh:
			return nil
		case <-time.After(*delay):
		}
		out, err := t.launch()
		if err == nil {
			return out
		}
		log.Printf("remotemode: %v", err)
		lastErr, upFor = err.Error(), 0
	}
}

// wait reaps the child and returns the reason it exited and how long it was up.
func (t *Tunnel) wait(out *tunnelOutput) (string, time.Duration) {
	err := out.cmd.Wait()
	out.flush()
	t.mu.Lock()
	jobobject.Close(t.job)
	t.cmd, t.job = nil, 0
	t.mu.Unlock()
	var upFor time.Duration
	if !out.upAt.IsZero() {
		upFor = time.Since(out.upAt)
	}
	switch {
	case out.lastErr != "":
		return out.lastErr, upFor
	case err != nil:
		return t.kind.name + " " + err.Error(), upFor
	default:
		return t.kind.name + " exited", upFor
	}
}

func (t *Tunnel) isStopped() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.stopped
}

func (t *Tunnel) redact(line string) string {
	if t.kind.secret == "" {
		return line
	}
	return strings.ReplaceAll(line, t.kind.secret, tunnelRedacted)
}

// tunnelNextBackoff returns the wait before the next restart, given the previous wait (0 for none)
// and how long the child that just exited was up.
func tunnelNextBackoff(prev, upFor time.Duration) time.Duration {
	if prev == 0 || upFor >= tunnelBackoffReset {
		return tunnelBackoffStart
	}
	return min(prev*2, tunnelBackoffMax)
}

// tunnelOutput receives cloudflared's stdout and stderr; exec calls Write from one goroutine at a
// time because both streams share this writer, and Wait returns only after the last Write.
type tunnelOutput struct {
	tunnel  *Tunnel
	cmd     *exec.Cmd
	buf     []byte
	upAt    time.Time
	lastErr string
}

func (o *tunnelOutput) Write(p []byte) (int, error) {
	o.buf = append(o.buf, p...)
	for {
		i := bytes.IndexByte(o.buf, '\n')
		if i < 0 {
			break
		}
		o.line(string(o.buf[:i]))
		o.buf = o.buf[i+1:]
	}
	if len(o.buf) > tunnelMaxLine {
		o.flush()
	}
	return len(p), nil
}

func (o *tunnelOutput) flush() {
	if len(o.buf) > 0 {
		o.line(string(o.buf))
		o.buf = nil
	}
}

func (o *tunnelOutput) line(raw string) {
	line := o.tunnel.redact(strings.TrimRight(raw, "\r"))
	if line == "" {
		return
	}
	kind := o.tunnel.kind
	log.Printf("remotemode: %s: %s", kind.name, line)
	if kind.isErr(line) {
		o.lastErr = line
	}
	if o.upAt.IsZero() && kind.notice != nil {
		if msg := kind.notice(line); msg != "" {
			o.lastErr = msg
			o.tunnel.onState(TunnelStarting, msg)
		}
	}
	if o.upAt.IsZero() && kind.isUp(line) {
		o.upAt = time.Now()
		o.tunnel.onState(TunnelUp, "")
	}
}

// cloudflared lines read `<timestamp> <LEVEL> <message>`
func tunnelIsErrLine(line string) bool {
	fields := strings.Fields(line)
	for i := 0; i < len(fields) && i < 2; i++ {
		if fields[i] == tunnelErrLevel {
			return true
		}
	}
	return false
}
