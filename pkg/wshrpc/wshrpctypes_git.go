// pkg/wshrpc/wshrpctypes_git.go
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
)

// GitCommands is the repo-first read domain: commit history and ref comparison. The older
// GitChangesCommand lives in ProjectCommands and stays there.
type GitCommands interface {
	GitHistoryCommand(ctx context.Context, data CommandGitHistoryData) (*CommandGitHistoryRtnData, error)
	GitDivergenceCommand(ctx context.Context, data CommandGitDivergenceData) (*CommandGitDivergenceRtnData, error)
	GitCommitChangesCommand(ctx context.Context, data CommandGitCommitChangesData) (*CommandGitCommitChangesRtnData, error)
	GitCompareChangesCommand(ctx context.Context, data CommandGitCompareChangesData) (*CommandGitCompareChangesRtnData, error)
	GitListFilesCommand(ctx context.Context, data CommandGitListFilesData) (*CommandGitListFilesRtnData, error)
	GitListIgnoredDirCommand(ctx context.Context, data CommandGitListIgnoredDirData) (*CommandGitListIgnoredDirRtnData, error)
	GitListWorktreesCommand(ctx context.Context, data CommandGitListWorktreesData) (*CommandGitListWorktreesRtnData, error)
	GitGrepCommand(ctx context.Context, data CommandGitGrepData) (*CommandGitGrepRtnData, error)
	GitFileAtRefCommand(ctx context.Context, data CommandGitFileAtRefData) (*CommandGitFileAtRefRtnData, error)
	GitReviewPatchCommand(ctx context.Context, data CommandGitReviewPatchData) (*CommandGitReviewPatchRtnData, error)
	GitFetchCommand(ctx context.Context, data CommandGitFetchData) (*CommandGitFetchRtnData, error)
	GitCommitCommand(ctx context.Context, data CommandGitCommitData) (*CommandGitCommitRtnData, error)
	GitBranchCountsCommand(ctx context.Context, data CommandGitBranchCountsData) (*CommandGitBranchCountsRtnData, error)
	GitCommitMessageCommand(ctx context.Context, data CommandGitCommitMessageData) (*CommandGitCommitMessageRtnData, error)
	GitPullCommand(ctx context.Context, data CommandGitSyncData) (*CommandGitSyncRtnData, error)
	GitPushCommand(ctx context.Context, data CommandGitSyncData) (*CommandGitSyncRtnData, error)
	GitBlameCommand(ctx context.Context, data CommandGitBlameData) (*CommandGitBlameRtnData, error)
	GitAgentEditsCommand(ctx context.Context, data CommandGitAgentEditsData) (*CommandGitAgentEditsRtnData, error)
	GitPatchCommand(ctx context.Context, data CommandGitPatchData) (*CommandGitPatchRtnData, error)
}

type CommandGitHistoryData struct {
	Cwd string `json:"cwd"`
	// Ref is a revision or range; "" walks all refs. Skip/Limit paginate. Author/Grep/Path filter.
	Ref    string `json:"ref,omitempty"`
	Skip   int    `json:"skip,omitempty"`
	Limit  int    `json:"limit,omitempty"`
	Author string `json:"author,omitempty"`
	Grep   string `json:"grep,omitempty"`
	Path   string `json:"path,omitempty"`
	// Body asks for each commit's message body beside its subject.
	Body bool `json:"body,omitempty"`
}

type CommandGitHistoryRtnData struct {
	Commits []gitinfo.HistoryCommit `json:"commits"`
	Head    string                  `json:"head"`
	IsRepo  bool                    `json:"isrepo"`
	// Set when the directory is a work tree but the log read failed. IsRepo:false and a populated
	// Failure are different states and the surface draws a different panel for each.
	Failure *gitinfo.GitFailure `json:"failure,omitempty"`
}

type CommandGitDivergenceData struct {
	Cwd  string `json:"cwd"`
	Base string `json:"base"`
	Head string `json:"head"`
}

type CommandGitDivergenceRtnData struct {
	Ahead       []gitinfo.HistoryCommit `json:"ahead"`
	Behind      []gitinfo.HistoryCommit `json:"behind"`
	MergeBase   string                  `json:"mergebase"`
	MergeBaseTs int64                   `json:"mergebasets"`
	IsRepo      bool                    `json:"isrepo"`
}

type CommandGitCommitChangesData struct {
	Cwd  string `json:"cwd"`
	Hash string `json:"hash"`
}

// Mirrors CommandGitChangesRtnData minus Branch and Ref, which are properties of the working-tree
// view and meaningless for a single commit.
type CommandGitCommitChangesRtnData struct {
	StatusZ string `json:"statusz"`
	Numstat string `json:"numstat"`
	IsRepo  bool   `json:"isrepo"`
}

type CommandGitCompareChangesData struct {
	Cwd  string `json:"cwd"`
	Base string `json:"base"`
	Head string `json:"head"`
	// Tips selects the two-dot range form: the full difference between the two tips, with base's
	// own commits folded in as reverse changes. Default false is the three-dot form, which is the
	// only one whose file list matches the N-ahead commit list beside it.
	Tips bool `json:"tips,omitempty"`
}

// Mirrors CommandGitCommitChangesRtnData: an aggregate is a change set like any other, so one
// frontend parser (parseGitChanges) serves the working tree, a single commit, and a two-ref range.
type CommandGitCompareChangesRtnData struct {
	StatusZ string `json:"statusz"`
	Numstat string `json:"numstat"`
	IsRepo  bool   `json:"isrepo"`
}

// AllowPlain lists a directory that is not a repository by walking it, instead of answering
// isrepo:false with no files. IsRepo still says which reader answered.
//
// Cached answers at once with the last git listing kept for cwd (in memory, else on disk), running no
// git: the tree shows it while a fresh listing walks. The reply's Cached says one was kept.
type CommandGitListFilesData struct {
	Cwd        string `json:"cwd"`
	AllowPlain bool   `json:"allowplain,omitempty"`
	Cached     bool   `json:"cached,omitempty"`
}

// Files are repo-relative, forward-slashed, sorted. Truncated reports that the repo exceeded the
// server's cap and Files is a prefix, so the finder can say so instead of implying completeness.
//
// Ignored is what .gitignore excludes, for the tree to show dimmed: a directory ignored as a whole is one
// entry ending in "/", listed on demand by GitListIgnoredDirCommand.
type CommandGitListFilesRtnData struct {
	Files     []string `json:"files"`
	Ignored   []string `json:"ignored,omitempty"`
	IsRepo    bool     `json:"isrepo"`
	Truncated bool     `json:"truncated,omitempty"`
	Cached    bool     `json:"cached,omitempty"` // a kept listing, for a Cached request; false when none was kept
}

// Dir is repo-relative, "" for cwd itself; the reply lists its entries one level deep, a directory ending in "/".
type CommandGitListIgnoredDirData struct {
	Cwd string `json:"cwd"`
	Dir string `json:"dir"`
}

type CommandGitListIgnoredDirRtnData struct {
	Entries []string `json:"entries"`
}

type CommandGitListWorktreesData struct {
	Cwd    string `json:"cwd"`
	Status bool   `json:"status,omitempty"` // also read each checkout's status (costs ~2 git calls per checkout)
}

type GitWorktree struct {
	Path   string `json:"path"`
	Branch string `json:"branch,omitempty"` // empty when detached
	IsMain bool   `json:"ismain,omitempty"`
	// set only when Status was asked for
	Head    string `json:"head,omitempty"`    // short sha; "" in an unborn repository
	Changed int    `json:"changed,omitempty"` // entries in `git status --porcelain`, untracked included
	Ahead   int    `json:"ahead,omitempty"`   // commits on this checkout's HEAD not on the main checkout's branch
	Behind  int    `json:"behind,omitempty"`
	HasBase bool   `json:"hasbase,omitempty"` // ahead/behind were computed (false for main, or when main is detached)
	Error   string `json:"error,omitempty"`   // this checkout's status read failed; the row says so
}

// Worktrees is main first and empty when cwd is not a repository.
type CommandGitListWorktreesRtnData struct {
	Worktrees []GitWorktree `json:"worktrees"`
}

// Include and Exclude are git pathspecs, so the filter runs inside git and before the match cap.
// AllowPlain searches a directory that is not a repository with a Go scan, matching those pathspecs
// the way git would.
type CommandGitGrepData struct {
	Cwd           string   `json:"cwd"`
	AllowPlain    bool     `json:"allowplain,omitempty"`
	Query         string   `json:"query"`
	Regex         bool     `json:"regex,omitempty"`
	WholeWord     bool     `json:"wholeword,omitempty"`
	CaseSensitive bool     `json:"casesensitive,omitempty"`
	Include       []string `json:"include,omitempty"`
	Exclude       []string `json:"exclude,omitempty"`
}

// Unlike the change-list and diff commands, which hand raw git output across the wire for one
// frontend parser to split, grep returns already-parsed matches — the mixed NUL-and-newline record
// format is the parsing Go already does for ls-files, the match cap has to be applied server-side
// regardless, and there is no second caller to share a TypeScript parser with.
type CommandGitGrepRtnData struct {
	Matches        []GitGrepMatch `json:"matches"`
	Truncated      bool           `json:"truncated,omitempty"`
	InvalidPattern bool           `json:"invalidpattern,omitempty"`
}

type GitGrepMatch struct {
	Path string `json:"path"`
	Line int    `json:"line"`
	Text string `json:"text"`
}

type CommandGitFileAtRefData struct {
	Cwd  string `json:"cwd"`
	Ref  string `json:"ref"`
	Path string `json:"path"`
	// MaxBytes refuses a blob larger than this without reading it. 0 = no cap.
	MaxBytes int64 `json:"maxbytes,omitempty"`
	// Raw sends a binary blob's bytes back in Data64 instead of dropping them.
	Raw bool `json:"raw,omitempty"`
	// Worktree reads the file on disk under Cwd instead of a blob; Ref is ignored.
	Worktree bool `json:"worktree,omitempty"`
	// LastChange reads the file as it was before the newest commit that changed it (gitinfo.LastChange); Ref is
	// ignored and the answer names that commit. A diff whose working copy matches HEAD shows that change this way.
	LastChange bool `json:"lastchange,omitempty"`
}

// Mirrors gitinfo.FileContent one field for one field: Binary, Missing and TooLarge are answers the
// caller renders, not errors, so each is a flag rather than an RPC failure.
type CommandGitFileAtRefRtnData struct {
	Content  string `json:"content"`
	Binary   bool   `json:"binary,omitempty"`
	Missing  bool   `json:"missing,omitempty"`
	TooLarge bool   `json:"toolarge,omitempty"`
	Size     int64  `json:"size,omitempty"`
	IsRepo   bool   `json:"isrepo"`
	// a Binary blob's bytes, base64, when the request set Raw
	Data64 string `json:"data64,omitempty"`
	// for a LastChange read: the commit whose change it is the side before, and its subject; empty when no commit
	// changed the file
	Commit  string `json:"commit,omitempty"`
	Subject string `json:"subject,omitempty"`
}

type CommandGitReviewPatchData struct {
	Cwd  string `json:"cwd"`
	Hash string `json:"hash,omitempty"` // "" = the working tree against Base, untracked files included
	Base string `json:"base,omitempty"` // "" = HEAD; ignored with a Hash
	// with Base and no Hash: Base..End, the committed changes alone (a landed run read up to its own tip, as
	// CommandGitChangesData.End bounds the file list); "" = the working tree
	End      string `json:"end,omitempty"`
	MaxBytes int64  `json:"maxbytes"` // per file
}

// The Diff surface's Review mode: every changed file of a selection, each with its own full-context
// patch (or an untracked file's text), sorted by path.
type CommandGitReviewPatchRtnData struct {
	IsRepo bool                      `json:"isrepo"`
	Files  []gitinfo.ReviewPatchFile `json:"files"`
}

type CommandGitFetchData struct {
	Cwd string `json:"cwd"`
	// "" defaults to origin.
	Remote string `json:"remote,omitempty"`
}

// A fetch can take far longer than the default RPC budget, and the budget the client sends binds the
// server's context too — so a caller must raise opts.timeout past gitinfo's own fetchTimeout or the
// read is cancelled underneath it.
type CommandGitFetchRtnData struct {
	FetchedAt int64 `json:"fetchedat"`
	// A missing remote or a credential prompt is a state the surface draws, not an RPC error: the
	// shipped GitFailure panel renders git's own stderr out of this.
	Failure *gitinfo.GitFailure `json:"failure,omitempty"`
	IsRepo  bool                `json:"isrepo"`
}

type CommandGitCommitData struct {
	Cwd     string   `json:"cwd"`
	Message string   `json:"message"`
	Paths   []string `json:"paths"` // cwd-relative, as GitChangesCommand lists them; a rename lists both ends
	Amend   bool     `json:"amend,omitempty"`
}

// A refused commit is data (Failure), as with Fetch; the RPC errors only when git cannot be asked at all.
type CommandGitCommitRtnData struct {
	Hash    string              `json:"hash,omitempty"`
	Failure *gitinfo.GitFailure `json:"failure,omitempty"`
}

// Ref is the branch's merge base, a full commit id, as a BranchBase read of GitChangesCommand echoes it. Counting a
// large branch takes up to two minutes: call it with a timeout above that.
type CommandGitBranchCountsData struct {
	Cwd string `json:"cwd"`
	Ref string `json:"ref"`
}

// Numstat may name a path twice; the later row stands.
type CommandGitBranchCountsRtnData struct {
	Numstat string `json:"numstat"`
}

type CommandGitCommitMessageData struct {
	Cwd string `json:"cwd"`
	// "" reads HEAD's message (what Amend loads); a hash reads that commit's (the Log tab's body).
	Ref string `json:"ref,omitempty"`
}

type CommandGitCommitMessageRtnData struct {
	Message string `json:"message"`
}

type CommandGitSyncData struct {
	Cwd string `json:"cwd"`
}

// Shared by GitPullCommand and GitPushCommand. As with Fetch, the client must raise opts.timeout past gitinfo's
// pullTimeout (55 s) or pushTimeout (120 s), or the call is cancelled underneath the git it is waiting on. A refusal
// (a diverged pull, a rejected push, a missing credential) is Failure, not an RPC error.
type CommandGitSyncRtnData struct {
	Moved   int                 `json:"moved"`
	Branch  string              `json:"branch,omitempty"` // a push's branch, so a publish can name what it created
	Failure *gitinfo.GitFailure `json:"failure,omitempty"`
}

type CommandGitBlameData struct {
	Cwd  string `json:"cwd"`
	Path string `json:"path"` // cwd-relative, forward slashes, like GitFileAtRefCommand
}

type GitBlameHunk struct {
	Start      int    `json:"start"` // 1-based line in the working-tree file
	Lines      int    `json:"lines"`
	Sha        string `json:"sha"` // full; all zeros = not committed
	Author     string `json:"author"`
	AuthorTime int64  `json:"authortime"` // unix seconds
	Subject    string `json:"subject"`
}

type GitBlameRun struct {
	RunId string `json:"runid"`
	Goal  string `json:"goal"`
}

// Mirrors gitinfo.BlameResult, plus Runs. Blame walks history, so a caller must raise opts.timeout past
// gitinfo's own blameTimeout or the read is cancelled underneath it.
type CommandGitBlameRtnData struct {
	Hunks     []GitBlameHunk         `json:"hunks"`          // porcelain groups in file order, unmerged
	Runs      map[string]GitBlameRun `json:"runs,omitempty"` // sha -> crediting run
	IsRepo    bool                   `json:"isrepo"`
	Untracked bool                   `json:"untracked,omitempty"`
}

// Ref "" diffs against HEAD. IgnoreWs is git's -w, the Diff surface's Hide whitespace. Path (cwd-relative,
// forward slashes) narrows the patch to that one path, matched literally; "" is the whole change set.
type CommandGitPatchData struct {
	Cwd string `json:"cwd"`
	Ref string `json:"ref,omitempty"`
	// End, with Ref, bounds the patch to Ref..End (an agent's edits range); untracked files are then left out
	End      string `json:"end,omitempty"`
	Path     string `json:"path,omitempty"`
	IgnoreWs bool   `json:"ignorews,omitempty"`
}

// Mirrors gitinfo.Patch: raw unified diff for the frontend's parseUnifiedDiff, untracked files included.
type CommandGitPatchRtnData struct {
	Patch     string `json:"patch"`
	IsRepo    bool   `json:"isrepo"`
	Truncated bool   `json:"truncated,omitempty"`
}

type CommandGitAgentEditsData struct {
	Cwd            string `json:"cwd"`
	TranscriptPath string `json:"transcriptpath"`
}

type GitAgentEditFile struct {
	Path string `json:"path"`           // cwd-relative, forward slashes
	Flag string `json:"flag,omitempty"` // "" | "approximate" | "outside"
}

// Base and End are synthetic commits (B and H) rebuilt from the agent's transcript, so the Diff surface
// can compare them like any two refs. An empty Base means there is nothing to show and Reason says why.
type CommandGitAgentEditsRtnData struct {
	Base      string             `json:"base"`
	End       string             `json:"end"`
	Files     []GitAgentEditFile `json:"files"`
	BashCalls int                `json:"bashcalls"` // Bash and PowerShell calls, whose changes no transcript records
	Reason    string             `json:"reason,omitempty"`
}
