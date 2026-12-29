// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/peerid"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshrpc/wshclient"
)

const (
	agentsShortIdLen     = 8
	agentsWaitPoll       = 2 * time.Second
	agentsWaitAgentPoll  = 5 * time.Second
	agentsWaitDefault    = 10 * time.Minute
	agentsNoRun          = "-"
	agentsAllProjectsTip = "wsh agents list --all shows every project"
	// a send to a sleeping agent waits for its wake: the server gives it 60 s to report in
	agentsSendTimeoutMs = 70_000
	agentsSelfMark      = "(you)"
	// after the folder name of a session in no project wsh knows
	agentsNoProjectMark = "(no project)"
	agentsTitleMax      = 60
	// a send to an agent on another machine must outlast the server's worst case: two tailscale status reads (10 s
	// each), the 4 s list and peer.Send's own 75 s wait for the wake, so 20 + 4 + 75 = 99 s, rounded up
	agentsPeerSendTimeoutMs = 110_000
	// a wait on another machine ends as lost once its polls have failed this long in a row
	agentsPeerLostAfter = 30 * time.Second
	// the text of the error a peer call returns while this machine's peer port is off (peer.ErrOff)
	agentsPeerOffText = "the peer port is off on this machine"
)

var agentsCmd = &cobra.Command{
	Use:   "agents",
	Short: "find a live agent tab, hand it a prompt, and read its last answer",
	Args:  cobra.NoArgs,
	RunE:  func(cmd *cobra.Command, args []string) error { return cmd.Help() },
}

var agentsListCmd = &cobra.Command{
	Use:     "list",
	Short:   "list this project's live claude and pi agent tabs",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsListRun,
}

var agentsSendCmd = &cobra.Command{
	Use:   "send <tab> [text]",
	Short: "hand a prompt to a live agent's session; it joins the turn the agent is running, if any",
	Long: `Hand a prompt to a live agent's session, so follow-up work goes to the session that already holds
the context instead of a new run. <tab> is a tab id or a unique prefix of one, as 'wsh agents list'
prints it; an agent on your other machine is <machine>:<tab> (open it with 'wsh peer on'). The text is the
argument or the contents of --file, never both.

The message arrives marked as sent by this agent, not typed by the user. The target cannot send one
back in the same turn: read its reply with 'wsh agents read <tab>', or pass --wait to have this
command wait for it.

A message that opens with a slash command ('/effort max', '/clear') is refused, and nothing is sent:
an agent never runs a command in another agent's session. Set a worker's effort or model when you
start it ('wsh agents start --effort', '--model'); for an agent already running, ask the user.

A sleeping agent (state 'sleeping' in 'wsh agents list') is woken first, which can take up to a
minute, and gets the message once it has reported in.`,
	Args:    cobra.RangeArgs(1, 2),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsSendRun,
}

var agentsWaitCmd = &cobra.Command{
	Use:   "wait <tab>",
	Short: "wait until a live agent stops working",
	Long: `Wait until a live agent stops working: its turn ends, it has a question or a permission prompt open for
the user, it goes to sleep, or its tab closes. <tab> is a tab id or a unique prefix of one, as 'wsh agents list' prints it. A target
that is not working ends the wait at once.

Run it as a background command to carry on when another agent is done: you are told when it ends,
and the cockpit nests your row under the agent you wait on.`,
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsWaitRun,
}

var agentsReadCmd = &cobra.Command{
	Use:     "read <tab>",
	Short:   "print a live agent's last answer",
	Args:    cobra.ExactArgs(1),
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsReadRun,
}

var agentsUnparkCmd = &cobra.Command{
	Use:   "unpark",
	Short: "bring back the sessions of ended runs that arcterm parked off the roster at launch",
	Long: "A run's sessions stay after it ends until the run is closed. A day after a run is done or cancelled, the next " +
		"launch parks them: they stay in the store, with their conversations, and the cockpit no longer loads them. " +
		"With no flag this prints how many are parked.",
	Args:    cobra.NoArgs,
	PreRunE: preRunSetupRpcClient,
	RunE:    agentsUnparkRun,
}

func agentsUnparkRun(cmd *cobra.Command, args []string) error {
	run, _ := cmd.Flags().GetString("run")
	all, _ := cmd.Flags().GetBool("all")
	if run != "" && all {
		return fmt.Errorf("--run and --all are two different asks: pass one")
	}
	rtn, err := wshclient.AgentsUnparkCommand(RpcClient, wshrpc.CommandAgentsUnparkData{RunOid: run, All: all}, &wshrpc.RpcOpts{Timeout: 30_000})
	if err != nil {
		return err
	}
	WriteStdout("%s\n", agentsUnparkLine(run != "" || all, rtn.Unparked, rtn.Parked))
	return nil
}

// agentsUnparkLine is what unpark prints: what came back when something was asked for, and what is still parked.
func agentsUnparkLine(asked bool, unparked int, parked int) string {
	if !asked {
		if parked == 0 {
			return "no sessions are parked"
		}
		return fmt.Sprintf("%d sessions of ended runs are parked (--run <oid> or --all brings them back)", parked)
	}
	return fmt.Sprintf("brought back %d sessions, %d still parked", unparked, parked)
}

func init() {
	agentsUnparkCmd.Flags().String("run", "", "the run whose sessions come back")
	agentsUnparkCmd.Flags().Bool("all", false, "every parked session")
	agentsCmd.AddCommand(agentsUnparkCmd)
	agentsListCmd.Flags().Bool("all", false, "every project, not just this one")
	agentsListCmd.Flags().Bool("json", false, "JSON output")
	agentsSendCmd.Flags().String("file", "", "read the text from this file instead of the argument")
	agentsSendCmd.Flags().Bool("wait", false, "wait for the target's answer and print it")
	agentsSendCmd.Flags().Duration("timeout", agentsWaitDefault, "how long --wait waits")
	agentsReadCmd.Flags().Bool("json", false, "JSON output")
	agentsWaitCmd.Flags().Duration("timeout", 0, "give up after this long (0 waits as long as it takes)")
	agentsCmd.AddCommand(agentsListCmd, agentsSendCmd, agentsReadCmd, agentsWaitCmd, agentsStartCmd, agentsCloseCmd)
	rootCmd.AddCommand(agentsCmd)
}

func agentsListRun(cmd *cobra.Command, args []string) error {
	rtn, err := wshclient.AgentsListCommand(RpcClient, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	if err != nil {
		return err
	}
	all, _ := cmd.Flags().GetBool("all")
	projectPath, projects, err := agentsCallerProject()
	if err != nil && !all {
		return err
	}
	if all {
		projectPath = ""
	}
	rows, hidden := agentsInProject(rtn.Agents, projectPath, projects)
	peerRows, peerHidden, peerLines := agentsListPeers(all, projectPath)
	rows = append(rows, peerRows...)
	hidden += peerHidden
	if isJSON(cmd) {
		// the rows are the JSON; what could not be listed goes to stderr
		for _, line := range peerLines {
			fmt.Fprintln(os.Stderr, line)
		}
		return jsonOut(rows)
	}
	for _, line := range agentsListLines(rows, projectPath != "", getTabIdFromEnv(), hidden, projects) {
		fmt.Println(line)
	}
	for _, line := range peerLines {
		fmt.Println(line)
	}
	return nil
}

// agentsListPeers asks this machine's wavesrv for the other machines' agents and keeps the rows agentsPeerRows keeps
// for the caller's project. A peer port that is off adds nothing; any other failure is one line to print.
func agentsListPeers(all bool, projectPath string) (rows []wshrpc.AgentInfo, hidden int, lines []string) {
	rtn, err := wshclient.PeerAgentsListCommand(RpcClient, wshrpc.CommandPeerAgentsListData{}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	if err != nil {
		if agentsPeerIsOff(err) {
			return nil, 0, nil
		}
		return nil, 0, []string{"could not list the agents on other machines: " + err.Error()}
	}
	origin := ""
	if projectPath != "" {
		origin = peerid.ReadOrigin(projectPath)
	}
	return agentsPeerRows(rtn.Peers, all, origin)
}

// agentsPeerIsOff says err is the peer port being off on this machine, which is no failure of a list
func agentsPeerIsOff(err error) bool {
	return err != nil && strings.Contains(err.Error(), agentsPeerOffText)
}

// agentsPeerRows flattens the peers' answers: a row stays when all is set, or when its origin is the caller project's
// (origin) and that is not ""; the others are counted as hidden. A peer that could not be reached is one line in errs.
// Every row carries its machine.
func agentsPeerRows(peers []wshrpc.PeerAgents, all bool, origin string) (rows []wshrpc.AgentInfo, hidden int, errs []string) {
	for _, p := range peers {
		if p.Err != "" {
			errs = append(errs, p.Err)
		}
		for _, row := range p.Agents {
			if row.Machine == "" {
				row.Machine = p.Machine
			}
			if all || (origin != "" && row.Origin == origin) {
				rows = append(rows, row)
			} else {
				hidden++
			}
		}
	}
	return rows, hidden, errs
}

// agentsPeerTarget reads a send, read or wait target: machine is "" for a tab on this machine
func agentsPeerTarget(arg string) (machine, tab string, err error) {
	addr, err := peerid.ParseAddr(arg)
	if err != nil {
		return "", "", err
	}
	return addr.Machine, addr.Tab, nil
}

// agentsPeerId is how a row on another machine is named: <machine>:<short tab>
func agentsPeerId(machine, tab string) string {
	if machine == "" {
		return agentsShort(tab)
	}
	return machine + ":" + agentsShort(tab)
}

// agentsRowId is the id column of a row: the short tab, with its machine in front on another machine's row
func agentsRowId(r wshrpc.AgentInfo) string {
	return agentsPeerId(r.Machine, r.TabId)
}

// agentsPeerRoster is one named machine's rows from a peer list, for a wait: its error line, or no answer from it at
// all, is a failed poll
func agentsPeerRoster(machine string, rtn *wshrpc.CommandPeerAgentsListRtnData) ([]wshrpc.AgentInfo, error) {
	rows := []wshrpc.AgentInfo{}
	for _, p := range rtn.Peers {
		if p.Err != "" {
			return nil, errors.New(p.Err)
		}
		for _, row := range p.Agents {
			if row.Machine == "" {
				row.Machine = p.Machine
			}
			rows = append(rows, row)
		}
	}
	if len(rtn.Peers) == 0 {
		return nil, fmt.Errorf("%s did not answer: it is not a machine whose agents arcterm can list", machine)
	}
	return rows, nil
}

// agentsRetryPeer wraps a poll of another machine so a failure is retried every poll until the calls have failed for
// agentsPeerLostAfter in a row, then it fails with the text of a wait that lost the machine. The off error is returned
// as it came: that is nothing to wait out. sleep and now are parameters so a test scripts them.
func agentsRetryPeer[T any](call func() (T, error), sleep func(time.Duration), now func() time.Time, poll time.Duration,
	machine, id string) func() (T, error) {
	return func() (T, error) {
		var failedSince time.Time
		for {
			v, err := call()
			if err == nil {
				return v, nil
			}
			if agentsPeerIsOff(err) {
				return v, err
			}
			if failedSince.IsZero() {
				failedSince = now()
			}
			if now().Sub(failedSince) >= agentsPeerLostAfter {
				var zero T
				return zero, fmt.Errorf("lost %s while waiting: %v; the turn on %s may still be running: run 'wsh agents read %s' once it is back",
					machine, err, machine, id)
			}
			sleep(poll)
		}
	}
}

// agentsCallerProject is the path of the project holding the current directory ("" when none does) and the path of
// every project wsh knows (registered, or a channel's)
func agentsCallerProject() (string, []string, error) {
	chans, err := runsChannels()
	if err != nil {
		return "", nil, err
	}
	here, err := runsMainCheckoutPath(context.Background(), ".")
	if err != nil {
		return "", nil, fmt.Errorf("resolving this project (pass --all to skip it): %w", err)
	}
	cfg, err := wshclient.GetFullConfigCommand(RpcClient, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	if err != nil {
		return "", nil, fmt.Errorf("reading the registered projects (pass --all to skip it): %w", err)
	}
	known := runsProjects(chans, cfg.Projects)
	paths := make([]string, len(known))
	for i, p := range known {
		paths[i] = p.path
	}
	if p := runsResolveProject(known, here); p != nil {
		return p.path, paths, nil
	}
	return "", paths, nil
}

// agentsOutside says a row's session works in no project wsh knows (projects): no project's list would show it. nil
// projects (--all, when they could not be read) are unknown, and say no. A row on another machine works in a folder
// this machine's projects say nothing about, so it is never outside.
func agentsOutside(row wshrpc.AgentInfo, projects []string) bool {
	return row.Machine == "" && projects != nil && !slices.ContainsFunc(projects, func(p string) bool { return runsPathWithin(row.ProjectPath, p) })
}

// agentsInProject keeps the rows inside projectPath, and those of sessions in no project (agentsOutside), which no
// project's list would show otherwise: a person's agent opened in a scratch folder was never found by an agent asking
// from its own project. An empty path keeps them all. hidden counts the rows left out, in other projects. Never nil,
// so --json prints [] for no rows.
func agentsInProject(rows []wshrpc.AgentInfo, projectPath string, projects []string) (kept []wshrpc.AgentInfo, hidden int) {
	kept = []wshrpc.AgentInfo{}
	for _, row := range rows {
		if projectPath == "" || runsPathWithin(row.ProjectPath, projectPath) || agentsOutside(row, projects) {
			kept = append(kept, row)
		} else {
			hidden++
		}
	}
	return kept, hidden
}

// agentsListLines prints a row per agent. Two sessions in one project read alike by name, and a worktree's
// session files under its main checkout's project, so a row also shows where the session works when that is
// not the checkout, its task title, and which row is the caller's own. A session in no project (agentsOutside)
// says so after its folder's name, and a filtered list that left agents out ends with how many and how to see them.
func agentsListLines(rows []wshrpc.AgentInfo, filtered bool, selfTab string, hidden int, projects []string) []string {
	more := ""
	if filtered && hidden > 0 {
		more = fmt.Sprintf("%d more in other projects; %s", hidden, agentsAllProjectsTip)
	}
	if len(rows) == 0 {
		if filtered {
			if more != "" {
				return []string{"no live agents in this project; " + more}
			}
			return []string{"no live agents in this project; " + agentsAllProjectsTip}
		}
		return []string{"no live agents"}
	}
	var buf strings.Builder
	w := tabwriter.NewWriter(&buf, 0, 4, 2, ' ', 0)
	for _, r := range rows {
		run := agentsNoRun
		if r.RunId != "" {
			run = agentsShort(r.RunId)
		}
		about := agentsTitle(r.Title)
		if r.Machine == "" && r.TabId == selfTab {
			about = strings.TrimSpace(agentsSelfMark + " " + about)
		}
		project := r.Project
		if agentsOutside(r, projects) {
			project = strings.TrimSpace(project + " " + agentsNoProjectMark)
		}
		fmt.Fprintln(w, strings.Join([]string{agentsRowId(r), r.Name, project, run, r.Harness, r.State, agentsWhere(r), about}, "\t"))
	}
	w.Flush()
	lines := strings.Split(strings.TrimRight(buf.String(), "\n"), "\n")
	if more != "" {
		lines = append(lines, more)
	}
	return lines
}

// agentsWhere is the session's directory when it is not its project's checkout, relative to the checkout when
// inside it (a .claude/worktrees tree), "-" otherwise
func agentsWhere(r wshrpc.AgentInfo) string {
	if r.Cwd == "" || runsNormPath(r.Cwd) == runsNormPath(r.ProjectPath) {
		return agentsNoRun
	}
	if runsPathWithin(r.Cwd, r.ProjectPath) {
		return runsNormPath(r.Cwd)[len(runsNormPath(r.ProjectPath))+1:]
	}
	return r.Cwd
}

// agentsTitle is a title on one line, cut to fit a terminal row
func agentsTitle(title string) string {
	t := []rune(strings.Join(strings.Fields(title), " "))
	if len(t) > agentsTitleMax {
		return string(t[:agentsTitleMax-1]) + "…"
	}
	return string(t)
}

func agentsShort(id string) string {
	return id[:min(agentsShortIdLen, len(id))]
}

func agentsSendRun(cmd *cobra.Command, args []string) error {
	file, _ := cmd.Flags().GetString("file")
	text, err := agentsSendText(args[1:], file)
	if err != nil {
		return err
	}
	machine, tab, err := agentsPeerTarget(args[0])
	if err != nil {
		return err
	}
	from, err := resolveBlockArg()
	if err != nil {
		return err
	}
	var sent *wshrpc.CommandAgentsSendRtnData
	if machine == "" {
		sent, err = wshclient.AgentsSendCommand(RpcClient, wshrpc.CommandAgentsSendData{Tab: args[0], Text: text, FromORef: from.String()},
			&wshrpc.RpcOpts{Timeout: agentsSendTimeoutMs})
	} else {
		sent, err = wshclient.PeerAgentsSendCommand(RpcClient, wshrpc.CommandPeerAgentsSendData{Machine: machine, Tab: tab, Text: text, FromORef: from.String()},
			&wshrpc.RpcOpts{Timeout: agentsPeerSendTimeoutMs})
	}
	if err != nil {
		return err
	}
	for _, line := range agentsSendLinesFor(machine, sent) {
		fmt.Println(line)
	}
	if wait, _ := cmd.Flags().GetBool("wait"); !wait {
		return nil
	}
	timeout, _ := cmd.Flags().GetDuration("timeout")
	read := func() (*wshrpc.CommandAgentsReadRtnData, error) {
		return wshclient.AgentsReadCommand(RpcClient, wshrpc.CommandAgentsReadData{Tab: sent.TabId}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	}
	if machine != "" {
		read = agentsRetryPeer(func() (*wshrpc.CommandAgentsReadRtnData, error) {
			return wshclient.PeerAgentsReadCommand(RpcClient, wshrpc.CommandPeerAgentsReadData{Machine: machine, Tab: sent.TabId}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
		}, time.Sleep, time.Now, agentsWaitPoll, machine, agentsPeerId(machine, sent.TabId))
	}
	answer, err := agentsWaitMachine(machine, read, time.Sleep, time.Now, sent, timeout)
	if err != nil {
		return err
	}
	for _, line := range agentsWaitLinesFor(machine, answer) {
		fmt.Println(line)
	}
	return nil
}

// agentsSendText is the message: the text argument or the file's contents, exactly one of them, not blank
func agentsSendText(textArgs []string, file string) (string, error) {
	if (len(textArgs) > 0) == (file != "") {
		return "", fmt.Errorf("pass the text as an argument or with --file, one of them")
	}
	text := ""
	if file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			return "", fmt.Errorf("reading --file: %w", err)
		}
		text = string(b)
	} else {
		text = textArgs[0]
	}
	if strings.TrimSpace(text) == "" {
		return "", fmt.Errorf("the message is empty")
	}
	return text, nil
}

func agentsSendLines(sent *wshrpc.CommandAgentsSendRtnData) []string {
	return agentsSendLinesFor("", sent)
}

// agentsSendLinesFor is agentsSendLines for a target on machine ("" is this one), named <machine>:<short tab>
func agentsSendLinesFor(machine string, sent *wshrpc.CommandAgentsSendRtnData) []string {
	how := "it has not started a turn yet, so the message may not have reached it"
	switch {
	case sent.MidTurn:
		how = "it joined the turn the agent is running"
	case sent.Started:
		how = "it started a turn"
	}
	id := agentsPeerId(machine, sent.TabId)
	return []string{
		fmt.Sprintf("sent to %s: %s", id, how),
		"read the answer with: wsh agents read " + id,
	}
}

// agentsWait polls read until the target has answered the send: it is no longer working and its last
// answer is newer than the send. A target that ends up asking the user is returned as it stands, since
// only the user can move it on. A send that started a turn fails once the target has stayed idle for the
// engine's wake-confirm window: the message did not reach the session. read, sleep and now are parameters
// so a test scripts them.
func agentsWait(read func() (*wshrpc.CommandAgentsReadRtnData, error), sleep func(time.Duration), now func() time.Time,
	sent *wshrpc.CommandAgentsSendRtnData, timeout time.Duration) (*wshrpc.CommandAgentsReadRtnData, error) {
	return agentsWaitMachine("", read, sleep, now, sent, timeout)
}

// agentsWaitMachine is agentsWait on a target on machine ("" is this one); its messages name the target <machine>:<tab>
func agentsWaitMachine(machine string, read func() (*wshrpc.CommandAgentsReadRtnData, error), sleep func(time.Duration), now func() time.Time,
	sent *wshrpc.CommandAgentsSendRtnData, timeout time.Duration) (*wshrpc.CommandAgentsReadRtnData, error) {
	id := agentsPeerId(machine, sent.TabId)
	start := now()
	deadline := start.Add(timeout)
	// a send into a running turn has no start to see, and the target may read idle between its turns
	started := sent.MidTurn
	for {
		r, err := read()
		if err != nil {
			return nil, err
		}
		if r.State == wshrpc.AgentsState_Asking {
			return r, nil
		}
		if r.State != wshrpc.AgentsState_Working && r.AnswerTs > sent.SentTs {
			return r, nil
		}
		started = started || r.State != wshrpc.AgentsState_Idle
		if !started && now().Sub(start) >= orchestrate.WakeConfirmTimeout {
			return nil, fmt.Errorf("%s did not start a turn within %s, so the message may not have reached it; look at its terminal, or run 'wsh agents read %s' later",
				id, orchestrate.WakeConfirmTimeout, id)
		}
		if !now().Before(deadline) {
			if r.State == wshrpc.AgentsState_Working {
				return nil, fmt.Errorf("%s is still working after %s; run 'wsh agents read %s' later", id, timeout, id)
			}
			// a send that joined a running turn can time out with the target idle and no answer newer than the send
			return nil, fmt.Errorf("%s is %s after %s and has not answered since the send; run 'wsh agents read %s' later", id, r.State, timeout, id)
		}
		sleep(agentsWaitPoll)
	}
}

func agentsWaitLines(r *wshrpc.CommandAgentsReadRtnData) []string {
	return agentsWaitLinesFor("", r)
}

// agentsWaitLinesFor is agentsWaitLines for a target on machine ("" is this one)
func agentsWaitLinesFor(machine string, r *wshrpc.CommandAgentsReadRtnData) []string {
	if r.State == wshrpc.AgentsState_Asking {
		id := agentsPeerId(machine, r.TabId)
		return []string{fmt.Sprintf("%s is waiting on the user: it has a question or a permission prompt open. Once it is answered, run 'wsh agents read %s'", id, id)}
	}
	return agentsReadLinesFor(machine, r)
}

func agentsWaitRun(cmd *cobra.Command, args []string) error {
	timeout, _ := cmd.Flags().GetDuration("timeout")
	machine, tab, err := agentsPeerTarget(args[0])
	if err != nil {
		return err
	}
	list := func() ([]wshrpc.AgentInfo, error) {
		rtn, err := wshclient.AgentsListCommand(RpcClient, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
		if err != nil {
			return nil, err
		}
		return rtn.Agents, nil
	}
	if machine != "" {
		list = agentsRetryPeer(func() ([]wshrpc.AgentInfo, error) {
			rtn, err := wshclient.PeerAgentsListCommand(RpcClient, wshrpc.CommandPeerAgentsListData{Machine: machine}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
			if err != nil {
				return nil, err
			}
			return agentsPeerRoster(machine, rtn)
		}, time.Sleep, time.Now, agentsWaitAgentPoll, machine, agentsPeerId(machine, tab))
	}
	line, err := agentsWaitFor(list, time.Sleep, time.Now, tab, timeout)
	if err != nil {
		return err
	}
	fmt.Println(line)
	return nil
}

// agentsWaitFor polls list until the agent tab names (a tab id or a unique prefix of one) is no longer working or
// is gone, and returns the line saying how it ended. A timeout of 0 never gives up. list, sleep and now are parameters
// so a test scripts them.
func agentsWaitFor(list func() ([]wshrpc.AgentInfo, error), sleep func(time.Duration), now func() time.Time,
	tab string, timeout time.Duration) (string, error) {
	rows, err := list()
	if err != nil {
		return "", err
	}
	target, err := agentsResolveTab(rows, tab)
	if err != nil {
		return "", err
	}
	who := fmt.Sprintf("%s (%s)", agentsRowId(*target), target.Name)
	deadline := now().Add(timeout)
	for {
		var row *wshrpc.AgentInfo
		for i := range rows {
			if rows[i].TabId == target.TabId {
				row = &rows[i]
			}
		}
		switch {
		case row == nil:
			return who + " closed", nil
		case row.State == wshrpc.AgentsState_Asking:
			return who + " is waiting on the user: it has a question or a permission prompt open", nil
		case row.State == wshrpc.AgentsState_Sleeping:
			return who + " is asleep", nil
		case row.State != wshrpc.AgentsState_Working:
			return fmt.Sprintf("%s stopped working: it is %s", who, row.State), nil
		}
		if timeout > 0 && !now().Before(deadline) {
			return "", fmt.Errorf("%s is still working after %s", who, timeout)
		}
		sleep(agentsWaitAgentPoll)
		if rows, err = list(); err != nil {
			return "", err
		}
	}
}

// agentsResolveTab finds the row tab names by its id or a unique prefix of one, as the server resolves a send
func agentsResolveTab(rows []wshrpc.AgentInfo, tab string) (*wshrpc.AgentInfo, error) {
	tab = strings.TrimSpace(tab)
	var matches []*wshrpc.AgentInfo
	for i := range rows {
		if rows[i].TabId == tab {
			return &rows[i], nil
		}
		if tab != "" && strings.HasPrefix(rows[i].TabId, tab) {
			matches = append(matches, &rows[i])
		}
	}
	switch len(matches) {
	case 0:
		return nil, fmt.Errorf("tab %q is not a live agent session; wsh agents list --all shows the live agents", tab)
	case 1:
		return matches[0], nil
	}
	names := make([]string, len(matches))
	for i, m := range matches {
		names[i] = fmt.Sprintf("%s (%s)", m.TabId, m.Name)
	}
	return nil, fmt.Errorf("tab %q matches several live agents: %s; use more of the id", tab, strings.Join(names, ", "))
}

func agentsReadRun(cmd *cobra.Command, args []string) error {
	machine, tab, err := agentsPeerTarget(args[0])
	if err != nil {
		return err
	}
	var rtn *wshrpc.CommandAgentsReadRtnData
	if machine == "" {
		rtn, err = wshclient.AgentsReadCommand(RpcClient, wshrpc.CommandAgentsReadData{Tab: args[0]}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	} else {
		rtn, err = wshclient.PeerAgentsReadCommand(RpcClient, wshrpc.CommandPeerAgentsReadData{Machine: machine, Tab: tab}, &wshrpc.RpcOpts{Timeout: runsReadTimeoutMs})
	}
	if err != nil {
		return err
	}
	if isJSON(cmd) {
		return jsonOut(rtn)
	}
	for _, line := range agentsReadLinesFor(machine, rtn) {
		fmt.Println(line)
	}
	return nil
}

func agentsReadLines(r *wshrpc.CommandAgentsReadRtnData) []string {
	return agentsReadLinesFor("", r)
}

// agentsReadLinesFor is agentsReadLines for an agent on machine ("" is this one)
func agentsReadLinesFor(machine string, r *wshrpc.CommandAgentsReadRtnData) []string {
	if r.Answer == "" {
		return []string{fmt.Sprintf("%s has not answered yet (state: %s)", agentsPeerId(machine, r.TabId), r.State)}
	}
	return []string{r.Answer}
}
