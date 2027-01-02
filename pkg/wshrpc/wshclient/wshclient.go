// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Generated Code. DO NOT EDIT.

package wshclient

import (
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/storage"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

// command "acceptdossieredge", wshserver.AcceptDossierEdgeCommand
func AcceptDossierEdgeCommand(w *wshutil.WshRpc, data wshrpc.CommandDossierEdgeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "acceptdossieredge", data, opts)
	return err
}

// command "ackrun", wshserver.AckRunCommand
func AckRunCommand(w *wshutil.WshRpc, data wshrpc.CommandAckRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "ackrun", data, opts)
	return err
}

// command "advancerun", wshserver.AdvanceRunCommand
func AdvanceRunCommand(w *wshutil.WshRpc, data wshrpc.CommandAdvanceRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "advancerun", data, opts)
	return err
}

// command "agentaskclear", wshserver.AgentAskClearCommand
func AgentAskClearCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentaskclear", data, opts)
	return err
}

// command "agentaskpending", wshserver.AgentAskPendingCommand
func AgentAskPendingCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "agentaskpending", data, opts)
	return resp, err
}

// command "agentcontrol", wshserver.AgentControlCommand
func AgentControlCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentControlData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.AgentControlMsg] {
	return sendRpcRequestResponseStreamHelper[wshrpc.AgentControlMsg](w, "agentcontrol", data, opts)
}

// command "agentcpu", wshserver.AgentCpuCommand
func AgentCpuCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.AgentCpuData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentCpuData](w, "agentcpu", nil, opts)
	return resp, err
}

// command "agentgroup", wshserver.AgentGroupCommand
func AgentGroupCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentGroupData, opts *wshrpc.RpcOpts) (*wshrpc.AgentGroupRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.AgentGroupRtnData](w, "agentgroup", data, opts)
	return resp, err
}

// command "agentpermissionanswer", wshserver.AgentPermissionAnswerCommand
func AgentPermissionAnswerCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentPermissionAnswerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentpermissionanswer", data, opts)
	return err
}

// command "agentpermissionpending", wshserver.AgentPermissionPendingCommand
func AgentPermissionPendingCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (baseds.AgentPermissionData, error) {
	resp, err := sendRpcRequestCallHelper[baseds.AgentPermissionData](w, "agentpermissionpending", data, opts)
	return resp, err
}

// command "agentpermissionraise", wshserver.AgentPermissionRaiseCommand
func AgentPermissionRaiseCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentPermissionRaiseData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentpermissionraise", data, opts)
	return err
}

// command "agentprompt", wshserver.AgentPromptCommand
func AgentPromptCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentPromptData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentprompt", data, opts)
	return err
}

// command "agentpromptdropped", wshserver.AgentPromptDroppedCommand
func AgentPromptDroppedCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentPromptDroppedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentpromptdropped", data, opts)
	return err
}

// command "agentsackorphan", wshserver.AgentsAckOrphanCommand
func AgentsAckOrphanCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsAckOrphanData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentsackorphan", data, opts)
	return err
}

// command "agentsassign", wshserver.AgentsAssignCommand
func AgentsAssignCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsAssignData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsSendRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsSendRtnData](w, "agentsassign", data, opts)
	return resp, err
}

// command "agentsclose", wshserver.AgentsCloseCommand
func AgentsCloseCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsCloseData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentsclose", data, opts)
	return err
}

// command "agentscreendialog", wshserver.AgentScreenDialogCommand
func AgentScreenDialogCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentScreenDialogData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentscreendialog", data, opts)
	return err
}

// command "agentslist", wshserver.AgentsListCommand
func AgentsListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsListRtnData](w, "agentslist", nil, opts)
	return resp, err
}

// command "agentsread", wshserver.AgentsReadCommand
func AgentsReadCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsReadData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsReadRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsReadRtnData](w, "agentsread", data, opts)
	return resp, err
}

// command "agentssend", wshserver.AgentsSendCommand
func AgentsSendCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSendData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsSendRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsSendRtnData](w, "agentssend", data, opts)
	return resp, err
}

// command "agentssetmodel", wshserver.AgentsSetModelCommand
func AgentsSetModelCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSetModelData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsSetModelRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsSetModelRtnData](w, "agentssetmodel", data, opts)
	return resp, err
}

// command "agentssetviewing", wshserver.AgentsSetViewingCommand
func AgentsSetViewingCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSetViewingData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentssetviewing", data, opts)
	return err
}

// command "agentssleep", wshserver.AgentsSleepCommand
func AgentsSleepCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSleepData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsSleepRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsSleepRtnData](w, "agentssleep", data, opts)
	return resp, err
}

// command "agentssleepafterrun", wshserver.AgentsSleepAfterRunCommand
func AgentsSleepAfterRunCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSleepAfterRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentssleepafterrun", data, opts)
	return err
}

// command "agentssleepaftersave", wshserver.AgentsSleepAfterSaveCommand
func AgentsSleepAfterSaveCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsSleepAfterSaveData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentssleepaftersave", data, opts)
	return err
}

// command "agentsstart", wshserver.AgentsStartCommand
func AgentsStartCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsStartData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsStartRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsStartRtnData](w, "agentsstart", data, opts)
	return resp, err
}

// command "agentsunpark", wshserver.AgentsUnparkCommand
func AgentsUnparkCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsUnparkData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsUnparkRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsUnparkRtnData](w, "agentsunpark", data, opts)
	return resp, err
}

// command "agentswake", wshserver.AgentsWakeCommand
func AgentsWakeCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentsWakeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "agentswake", data, opts)
	return err
}

// command "agentsyncadopt", wshserver.AgentSyncAdoptCommand
func AgentSyncAdoptCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncAdoptData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncAdoptRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncAdoptRtnData](w, "agentsyncadopt", data, opts)
	return resp, err
}

// command "agentsyncapply", wshserver.AgentSyncApplyCommand
func AgentSyncApplyCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncApplyData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncApplyRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncApplyRtnData](w, "agentsyncapply", data, opts)
	return resp, err
}

// command "agentsyncskillcreate", wshserver.AgentSyncSkillCreateCommand
func AgentSyncSkillCreateCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncSkillCreateData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSkillDocRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSkillDocRtnData](w, "agentsyncskillcreate", data, opts)
	return resp, err
}

// command "agentsyncskillread", wshserver.AgentSyncSkillReadCommand
func AgentSyncSkillReadCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncSkillReadData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSkillDocRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSkillDocRtnData](w, "agentsyncskillread", data, opts)
	return resp, err
}

// command "agentsyncskills", wshserver.AgentSyncSkillsCommand
func AgentSyncSkillsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSkillsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSkillsRtnData](w, "agentsyncskills", nil, opts)
	return resp, err
}

// command "agentsyncskillwrite", wshserver.AgentSyncSkillWriteCommand
func AgentSyncSkillWriteCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncSkillWriteData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSteeringWriteRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSteeringWriteRtnData](w, "agentsyncskillwrite", data, opts)
	return resp, err
}

// command "agentsyncstatus", wshserver.AgentSyncStatusCommand
func AgentSyncStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncStatusRtnData](w, "agentsyncstatus", nil, opts)
	return resp, err
}

// command "agentsyncsteeringread", wshserver.AgentSyncSteeringReadCommand
func AgentSyncSteeringReadCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSteeringReadRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSteeringReadRtnData](w, "agentsyncsteeringread", nil, opts)
	return resp, err
}

// command "agentsyncsteeringwrite", wshserver.AgentSyncSteeringWriteCommand
func AgentSyncSteeringWriteCommand(w *wshutil.WshRpc, data wshrpc.CommandAgentSyncSteeringWriteData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentSyncSteeringWriteRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentSyncSteeringWriteRtnData](w, "agentsyncsteeringwrite", data, opts)
	return resp, err
}

// command "analyzeusage", wshserver.AnalyzeUsageCommand
func AnalyzeUsageCommand(w *wshutil.WshRpc, data wshrpc.CommandAnalyzeUsageData, opts *wshrpc.RpcOpts) (*wshrpc.UsageInsights, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UsageInsights](w, "analyzeusage", data, opts)
	return resp, err
}

// command "answeragent", wshserver.AnswerAgentCommand
func AnswerAgentCommand(w *wshutil.WshRpc, data wshrpc.CommandAnswerAgentData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "answeragent", data, opts)
	return err
}

// command "appenddossierdecision", wshserver.AppendDossierDecisionCommand
func AppendDossierDecisionCommand(w *wshutil.WshRpc, data wshrpc.CommandAppendDossierDecisionData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAppendDossierDecisionRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAppendDossierDecisionRtnData](w, "appenddossierdecision", data, opts)
	return resp, err
}

// command "ask", wshserver.AskCommand
func AskCommand(w *wshutil.WshRpc, data wshrpc.CommandAskData, opts *wshrpc.RpcOpts) (wshrpc.AskRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.AskRtnData](w, "ask", data, opts)
	return resp, err
}

// command "askmemoryagent", wshserver.AskMemoryAgentCommand
func AskMemoryAgentCommand(w *wshutil.WshRpc, data wshrpc.CommandAskMemoryAgentData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "askmemoryagent", data, opts)
	return err
}

// command "authenticate", wshserver.AuthenticateCommand
func AuthenticateCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticate", data, opts)
	return resp, err
}

// command "authenticatetoken", wshserver.AuthenticateTokenCommand
func AuthenticateTokenCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateTokenData, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticatetoken", data, opts)
	return resp, err
}

// command "authenticatetokenverify", wshserver.AuthenticateTokenVerifyCommand
func AuthenticateTokenVerifyCommand(w *wshutil.WshRpc, data wshrpc.CommandAuthenticateTokenData, opts *wshrpc.RpcOpts) (wshrpc.CommandAuthenticateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandAuthenticateRtnData](w, "authenticatetokenverify", data, opts)
	return resp, err
}

// command "bashhistory", wshserver.BashHistoryCommand
func BashHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandBashHistoryData, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "bashhistory", data, opts)
	return resp, err
}

// command "blockslist", wshserver.BlocksListCommand
func BlocksListCommand(w *wshutil.WshRpc, data wshrpc.BlocksListRequest, opts *wshrpc.RpcOpts) ([]wshrpc.BlocksListEntry, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.BlocksListEntry](w, "blockslist", data, opts)
	return resp, err
}

// command "boardagentdraw", wshserver.BoardAgentDrawCommand
func BoardAgentDrawCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardAgentDrawData, opts *wshrpc.RpcOpts) (*wshrpc.BoardAgentDrawRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardAgentDrawRtnData](w, "boardagentdraw", data, opts)
	return resp, err
}

// command "boardanswerack", wshserver.BoardAnswerAckCommand
func BoardAnswerAckCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardAnswerAckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardanswerack", data, opts)
	return err
}

// command "boardanswerinbox", wshserver.BoardAnswerInboxCommand
func BoardAnswerInboxCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) ([]wshrpc.BoardAnswer, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.BoardAnswer](w, "boardanswerinbox", data, opts)
	return resp, err
}

// command "boardanswersend", wshserver.BoardAnswerSendCommand
func BoardAnswerSendCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardAnswerSendData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardanswersend", data, opts)
	return err
}

// command "boardask", wshserver.BoardAskCommand
func BoardAskCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardAskData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardask", data, opts)
	return err
}

// command "boardaskretry", wshserver.BoardAskRetryCommand
func BoardAskRetryCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardTurnData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardaskretry", data, opts)
	return err
}

// command "boardaskstop", wshserver.BoardAskStopCommand
func BoardAskStopCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardaskstop", data, opts)
	return err
}

// command "boarddelete", wshserver.BoardDeleteCommand
func BoardDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boarddelete", data, opts)
	return err
}

// command "boardlist", wshserver.BoardListCommand
func BoardListCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardListData, opts *wshrpc.RpcOpts) (*wshrpc.BoardListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardListRtnData](w, "boardlist", data, opts)
	return resp, err
}

// command "boardread", wshserver.BoardReadCommand
func BoardReadCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) (*wshrpc.BoardReadRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardReadRtnData](w, "boardread", data, opts)
	return resp, err
}

// command "boardrename", wshserver.BoardRenameCommand
func BoardRenameCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRenameData, opts *wshrpc.RpcOpts) (*wshrpc.BoardInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardInfo](w, "boardrename", data, opts)
	return resp, err
}

// command "boardreroute", wshserver.BoardRerouteCommand
func BoardRerouteCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardTurnData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardreroute", data, opts)
	return err
}

// command "boardsave", wshserver.BoardSaveCommand
func BoardSaveCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardSaveData, opts *wshrpc.RpcOpts) (*wshrpc.BoardSaveRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardSaveRtnData](w, "boardsave", data, opts)
	return resp, err
}

// command "boardtakeover", wshserver.BoardTakeOverCommand
func BoardTakeOverCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardTakeOverData, opts *wshrpc.RpcOpts) (*wshrpc.BoardInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardInfo](w, "boardtakeover", data, opts)
	return resp, err
}

// command "boardtalk", wshserver.BoardTalkCommand
func BoardTalkCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) (*wshrpc.BoardTalk, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardTalk](w, "boardtalk", data, opts)
	return resp, err
}

// command "boardundobegin", wshserver.BoardUndoBeginCommand
func BoardUndoBeginCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardRefData, opts *wshrpc.RpcOpts) (*wshrpc.BoardUndo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BoardUndo](w, "boardundobegin", data, opts)
	return resp, err
}

// command "boardundodone", wshserver.BoardUndoDoneCommand
func BoardUndoDoneCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardUndoDoneData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boardundodone", data, opts)
	return err
}

// command "boarduntie", wshserver.BoardUntieCommand
func BoardUntieCommand(w *wshutil.WshRpc, data wshrpc.CommandBoardTakeOverData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "boarduntie", data, opts)
	return err
}

// command "brainstormcheck", wshserver.BrainstormCheckCommand
func BrainstormCheckCommand(w *wshutil.WshRpc, data wshrpc.CommandBrainstormCheckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "brainstormcheck", data, opts)
	return err
}

// command "brainstormchecktimes", wshserver.BrainstormCheckTimesCommand
func BrainstormCheckTimesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.BrainstormCheckTimes, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BrainstormCheckTimes](w, "brainstormchecktimes", nil, opts)
	return resp, err
}

// command "brainstormjudge", wshserver.BrainstormJudgeCommand
func BrainstormJudgeCommand(w *wshutil.WshRpc, data wshrpc.CommandBrainstormJudgeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "brainstormjudge", data, opts)
	return err
}

// command "brainstormjudgestop", wshserver.BrainstormJudgeStopCommand
func BrainstormJudgeStopCommand(w *wshutil.WshRpc, data wshrpc.CommandBrainstormJudgeStopData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "brainstormjudgestop", data, opts)
	return err
}

// command "bugreportclaim", wshserver.BugReportClaimCommand
func BugReportClaimCommand(w *wshutil.WshRpc, data wshrpc.CommandBugReportClaimData, opts *wshrpc.RpcOpts) (*wshrpc.CommandBugReportClaimRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandBugReportClaimRtnData](w, "bugreportclaim", data, opts)
	return resp, err
}

// command "bugreportdone", wshserver.BugReportDoneCommand
func BugReportDoneCommand(w *wshutil.WshRpc, data wshrpc.CommandBugReportDoneData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "bugreportdone", data, opts)
	return err
}

// command "bugreportlist", wshserver.BugReportListCommand
func BugReportListCommand(w *wshutil.WshRpc, data wshrpc.CommandBugReportListData, opts *wshrpc.RpcOpts) ([]wshrpc.BugReport, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.BugReport](w, "bugreportlist", data, opts)
	return resp, err
}

// command "bugreportsave", wshserver.BugReportSaveCommand
func BugReportSaveCommand(w *wshutil.WshRpc, data wshrpc.CommandBugReportSaveData, opts *wshrpc.RpcOpts) (*wshrpc.BugReportStatus, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BugReportStatus](w, "bugreportsave", data, opts)
	return resp, err
}

// command "bugreportstatus", wshserver.BugReportStatusCommand
func BugReportStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.BugReportStatus, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.BugReportStatus](w, "bugreportstatus", nil, opts)
	return resp, err
}

// command "cancelrun", wshserver.CancelRunCommand
func CancelRunCommand(w *wshutil.WshRpc, data wshrpc.CommandCancelRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "cancelrun", data, opts)
	return err
}

// command "canvasserve", wshserver.CanvasServeCommand
func CanvasServeCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "canvasserve", data, opts)
	return resp, err
}

// command "chathabithide", wshserver.ChatHabitHideCommand
func ChatHabitHideCommand(w *wshutil.WshRpc, data wshrpc.CommandChatHabitHideData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "chathabithide", data, opts)
	return err
}

// command "chathabits", wshserver.ChatHabitsCommand
func ChatHabitsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandChatHabitsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandChatHabitsRtnData](w, "chathabits", nil, opts)
	return resp, err
}

// command "chatjudge", wshserver.ChatJudgeCommand
func ChatJudgeCommand(w *wshutil.WshRpc, data wshrpc.CommandChatJudgeData, opts *wshrpc.RpcOpts) (*wshrpc.ChatJudgeRecord, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ChatJudgeRecord](w, "chatjudge", data, opts)
	return resp, err
}

// command "chatjudgelist", wshserver.ChatJudgeListCommand
func ChatJudgeListCommand(w *wshutil.WshRpc, data wshrpc.CommandChatJudgeListData, opts *wshrpc.RpcOpts) (*wshrpc.CommandChatJudgeListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandChatJudgeListRtnData](w, "chatjudgelist", data, opts)
	return resp, err
}

// command "chatjudgestop", wshserver.ChatJudgeStopCommand
func ChatJudgeStopCommand(w *wshutil.WshRpc, data wshrpc.CommandChatJudgeStopData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "chatjudgestop", data, opts)
	return err
}

// command "chatsuggest", wshserver.ChatSuggestCommand
func ChatSuggestCommand(w *wshutil.WshRpc, data wshrpc.CommandChatSuggestData, opts *wshrpc.RpcOpts) (*wshrpc.CommandChatSuggestRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandChatSuggestRtnData](w, "chatsuggest", data, opts)
	return resp, err
}

// command "chatsuggesthookbegin", wshserver.ChatSuggestHookBeginCommand
func ChatSuggestHookBeginCommand(w *wshutil.WshRpc, data wshrpc.CommandChatSuggestHookBeginData, opts *wshrpc.RpcOpts) (*wshrpc.CommandChatSuggestHookBeginRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandChatSuggestHookBeginRtnData](w, "chatsuggesthookbegin", data, opts)
	return resp, err
}

// command "chatsuggesthookend", wshserver.ChatSuggestHookEndCommand
func ChatSuggestHookEndCommand(w *wshutil.WshRpc, data wshrpc.CommandChatSuggestHookEndData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "chatsuggesthookend", data, opts)
	return err
}

// command "checkmemoryhygiene", wshserver.CheckMemoryHygieneCommand
func CheckMemoryHygieneCommand(w *wshutil.WshRpc, data wshrpc.CommandCheckMemoryHygieneData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "checkmemoryhygiene", data, opts)
	return err
}

// command "claudeaccountadd", wshserver.ClaudeAccountAddCommand
func ClaudeAccountAddCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeAccountAddData, opts *wshrpc.RpcOpts) (*wshrpc.ClaudeAccountData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ClaudeAccountData](w, "claudeaccountadd", data, opts)
	return resp, err
}

// command "claudeaccountlist", wshserver.ClaudeAccountListCommand
func ClaudeAccountListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandClaudeAccountListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandClaudeAccountListRtnData](w, "claudeaccountlist", nil, opts)
	return resp, err
}

// command "claudeaccountremove", wshserver.ClaudeAccountRemoveCommand
func ClaudeAccountRemoveCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeAccountRemoveData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "claudeaccountremove", data, opts)
	return err
}

// command "claudeaccountrename", wshserver.ClaudeAccountRenameCommand
func ClaudeAccountRenameCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeAccountRenameData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "claudeaccountrename", data, opts)
	return err
}

// command "claudeaccountsetemail", wshserver.ClaudeAccountSetEmailCommand
func ClaudeAccountSetEmailCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeAccountSetEmailData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "claudeaccountsetemail", data, opts)
	return err
}

// command "claudecontext", wshserver.ClaudeContextCommand
func ClaudeContextCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeContextData, opts *wshrpc.RpcOpts) (*wshrpc.CommandClaudeContextRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandClaudeContextRtnData](w, "claudecontext", data, opts)
	return resp, err
}

// command "claudememorydelete", wshserver.ClaudeMemoryDeleteCommand
func ClaudeMemoryDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandClaudeMemoryDeleteData, opts *wshrpc.RpcOpts) (*wshrpc.CommandClaudeMemoryDeleteRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandClaudeMemoryDeleteRtnData](w, "claudememorydelete", data, opts)
	return resp, err
}

// command "cleanslateget", wshserver.CleanSlateGetCommand
func CleanSlateGetCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CleanSlateData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CleanSlateData](w, "cleanslateget", nil, opts)
	return resp, err
}

// command "cleanslatepreview", wshserver.CleanSlatePreviewCommand
func CleanSlatePreviewCommand(w *wshutil.WshRpc, data wshrpc.CommandCleanSlateStopData, opts *wshrpc.RpcOpts) (*wshrpc.CleanSlatePreviewData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CleanSlatePreviewData](w, "cleanslatepreview", data, opts)
	return resp, err
}

// command "cleanslateresume", wshserver.CleanSlateResumeCommand
func CleanSlateResumeCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CleanSlateResumeData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CleanSlateResumeData](w, "cleanslateresume", nil, opts)
	return resp, err
}

// command "cleanslatestop", wshserver.CleanSlateStopCommand
func CleanSlateStopCommand(w *wshutil.WshRpc, data wshrpc.CommandCleanSlateStopData, opts *wshrpc.RpcOpts) (*wshrpc.CleanSlateData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CleanSlateData](w, "cleanslatestop", data, opts)
	return resp, err
}

// command "cleanstorage", wshserver.CleanStorageCommand
func CleanStorageCommand(w *wshutil.WshRpc, data wshrpc.CommandCleanStorageData, opts *wshrpc.RpcOpts) (*storage.StorageCleanResult, error) {
	resp, err := sendRpcRequestCallHelper[*storage.StorageCleanResult](w, "cleanstorage", data, opts)
	return resp, err
}

// command "closeruns", wshserver.CloseRunsCommand
func CloseRunsCommand(w *wshutil.WshRpc, data wshrpc.CommandCloseRunsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandCloseRunsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandCloseRunsRtnData](w, "closeruns", data, opts)
	return resp, err
}

// command "consult", wshserver.ConsultCommand
func ConsultCommand(w *wshutil.WshRpc, data wshrpc.CommandConsultData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.ConsultChunk] {
	return sendRpcRequestResponseStreamHelper[wshrpc.ConsultChunk](w, "consult", data, opts)
}

// command "controllerappendoutput", wshserver.ControllerAppendOutputCommand
func ControllerAppendOutputCommand(w *wshutil.WshRpc, data wshrpc.CommandControllerAppendOutputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerappendoutput", data, opts)
	return err
}

// command "controllerdestroy", wshserver.ControllerDestroyCommand
func ControllerDestroyCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerdestroy", data, opts)
	return err
}

// command "controllerinput", wshserver.ControllerInputCommand
func ControllerInputCommand(w *wshutil.WshRpc, data wshrpc.CommandBlockInputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerinput", data, opts)
	return err
}

// command "controllerresync", wshserver.ControllerResyncCommand
func ControllerResyncCommand(w *wshutil.WshRpc, data wshrpc.CommandControllerResyncData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "controllerresync", data, opts)
	return err
}

// command "councilasktoo", wshserver.CouncilAskTooCommand
func CouncilAskTooCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilAskTooData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilasktoo", data, opts)
	return err
}

// command "councilautogenerate", wshserver.CouncilAutoGenerateCommand
func CouncilAutoGenerateCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilAutoGenerateData, opts *wshrpc.RpcOpts) (*council.CouncilAutoGenerate, error) {
	resp, err := sendRpcRequestCallHelper[*council.CouncilAutoGenerate](w, "councilautogenerate", data, opts)
	return resp, err
}

// command "councilbench", wshserver.CouncilBenchCommand
func CouncilBenchCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilBenchData, opts *wshrpc.RpcOpts) (*wshrpc.CouncilBenchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilBenchRtnData](w, "councilbench", data, opts)
	return resp, err
}

// command "councilbenchrejudge", wshserver.CouncilBenchRejudgeCommand
func CouncilBenchRejudgeCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilBenchRejudgeData, opts *wshrpc.RpcOpts) (*wshrpc.CouncilBenchRejudgeRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilBenchRejudgeRtnData](w, "councilbenchrejudge", data, opts)
	return resp, err
}

// command "councilbenchresults", wshserver.CouncilBenchResultsCommand
func CouncilBenchResultsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CouncilBenchResultsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilBenchResultsRtnData](w, "councilbenchresults", nil, opts)
	return resp, err
}

// command "councilbenchstop", wshserver.CouncilBenchStopCommand
func CouncilBenchStopCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CouncilBenchStopRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilBenchStopRtnData](w, "councilbenchstop", nil, opts)
	return resp, err
}

// command "councilcontinue", wshserver.CouncilContinueCommand
func CouncilContinueCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilContinueData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilcontinue", data, opts)
	return err
}

// command "councildelete", wshserver.CouncilDeleteCommand
func CouncilDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councildelete", data, opts)
	return err
}

// command "councildirection", wshserver.CouncilDirectionCommand
func CouncilDirectionCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilDirectionData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councildirection", data, opts)
	return err
}

// command "councildraft", wshserver.CouncilDraftCommand
func CouncilDraftCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilDraftData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councildraft", data, opts)
	return err
}

// command "councilestimate", wshserver.CouncilEstimateCommand
func CouncilEstimateCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilEstimateData, opts *wshrpc.RpcOpts) (*wshrpc.CouncilEstimateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilEstimateRtnData](w, "councilestimate", data, opts)
	return resp, err
}

// command "councilfinalpick", wshserver.CouncilFinalPickCommand
func CouncilFinalPickCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilFinalPickData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilfinalpick", data, opts)
	return err
}

// command "councilget", wshserver.CouncilGetCommand
func CouncilGetCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilIdData, opts *wshrpc.RpcOpts) (*council.Council, error) {
	resp, err := sendRpcRequestCallHelper[*council.Council](w, "councilget", data, opts)
	return resp, err
}

// command "councillist", wshserver.CouncilListCommand
func CouncilListCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilListData, opts *wshrpc.RpcOpts) ([]*council.Council, error) {
	resp, err := sendRpcRequestCallHelper[[]*council.Council](w, "councillist", data, opts)
	return resp, err
}

// command "councilmemory", wshserver.CouncilMemoryCommand
func CouncilMemoryCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilMemoryData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilmemory", data, opts)
	return err
}

// command "councilpin", wshserver.CouncilPinCommand
func CouncilPinCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilPinData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilpin", data, opts)
	return err
}

// command "councilrate", wshserver.CouncilRateCommand
func CouncilRateCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilRateData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilrate", data, opts)
	return err
}

// command "councilrefigure", wshserver.CouncilRefigureCommand
func CouncilRefigureCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilRefigureData, opts *wshrpc.RpcOpts) (*wshrpc.CouncilRefigureRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilRefigureRtnData](w, "councilrefigure", data, opts)
	return resp, err
}

// command "councilreply", wshserver.CouncilReplyCommand
func CouncilReplyCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilReplyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilreply", data, opts)
	return err
}

// command "councilretry", wshserver.CouncilRetryCommand
func CouncilRetryCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilRetryData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilretry", data, opts)
	return err
}

// command "councilroles", wshserver.CouncilRolesCommand
func CouncilRolesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CouncilRolesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilRolesRtnData](w, "councilroles", nil, opts)
	return resp, err
}

// command "councilsavedoc", wshserver.CouncilSaveDocCommand
func CouncilSaveDocCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilSaveDocData, opts *wshrpc.RpcOpts) (*wshrpc.CouncilSaveDocRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CouncilSaveDocRtnData](w, "councilsavedoc", data, opts)
	return resp, err
}

// command "councilsavegroup", wshserver.CouncilSaveGroupCommand
func CouncilSaveGroupCommand(w *wshutil.WshRpc, data council.CouncilGroup, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilsavegroup", data, opts)
	return err
}

// command "councilstart", wshserver.CouncilStartCommand
func CouncilStartCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilStartData, opts *wshrpc.RpcOpts) (*council.Council, error) {
	resp, err := sendRpcRequestCallHelper[*council.Council](w, "councilstart", data, opts)
	return resp, err
}

// command "councilstop", wshserver.CouncilStopCommand
func CouncilStopCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilstop", data, opts)
	return err
}

// command "councilsuggest", wshserver.CouncilSuggestCommand
func CouncilSuggestCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilSuggestData, opts *wshrpc.RpcOpts) (*council.CouncilSuggestion, error) {
	resp, err := sendRpcRequestCallHelper[*council.CouncilSuggestion](w, "councilsuggest", data, opts)
	return resp, err
}

// command "councilsummarize", wshserver.CouncilSummarizeCommand
func CouncilSummarizeCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilsummarize", data, opts)
	return err
}

// command "councilthumb", wshserver.CouncilThumbCommand
func CouncilThumbCommand(w *wshutil.WshRpc, data wshrpc.CommandCouncilThumbData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "councilthumb", data, opts)
	return err
}

// command "createblock", wshserver.CreateBlockCommand
func CreateBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateBlockData, opts *wshrpc.RpcOpts) (waveobj.ORef, error) {
	resp, err := sendRpcRequestCallHelper[waveobj.ORef](w, "createblock", data, opts)
	return resp, err
}

// command "createchannel", wshserver.CreateChannelCommand
func CreateChannelCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateChannelData, opts *wshrpc.RpcOpts) (*waveobj.Channel, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.Channel](w, "createchannel", data, opts)
	return resp, err
}

// command "createchildrun", wshserver.CreateChildRunCommand
func CreateChildRunCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateChildRunData, opts *wshrpc.RpcOpts) (*wshrpc.CommandCreateChildRunRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandCreateChildRunRtnData](w, "createchildrun", data, opts)
	return resp, err
}

// command "createproject", wshserver.CreateProjectCommand
func CreateProjectCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateProjectData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "createproject", data, opts)
	return err
}

// command "createrun", wshserver.CreateRunCommand
func CreateRunCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateRunData, opts *wshrpc.RpcOpts) (*wshrpc.CommandCreateRunRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandCreateRunRtnData](w, "createrun", data, opts)
	return resp, err
}

// command "createworktree", wshserver.CreateWorktreeCommand
func CreateWorktreeCommand(w *wshutil.WshRpc, data wshrpc.CommandCreateWorktreeData, opts *wshrpc.RpcOpts) (wshrpc.CommandCreateWorktreeRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandCreateWorktreeRtnData](w, "createworktree", data, opts)
	return resp, err
}

// command "dagaction", wshserver.DagActionCommand
func DagActionCommand(w *wshutil.WshRpc, data wshrpc.CommandDagActionData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dagaction", data, opts)
	return err
}

// command "daganswer", wshserver.DagAnswerCommand
func DagAnswerCommand(w *wshutil.WshRpc, data wshrpc.CommandDagAnswerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "daganswer", data, opts)
	return err
}

// command "dagasks", wshserver.DagAsksCommand
func DagAsksCommand(w *wshutil.WshRpc, data wshrpc.CommandDagStatusData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDagAsksRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDagAsksRtnData](w, "dagasks", data, opts)
	return resp, err
}

// command "daggoalpost", wshserver.DagGoalpostCommand
func DagGoalpostCommand(w *wshutil.WshRpc, data wshrpc.CommandDagGoalpostData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDagGoalpostRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDagGoalpostRtnData](w, "daggoalpost", data, opts)
	return resp, err
}

// command "dagmerge", wshserver.DagMergeCommand
func DagMergeCommand(w *wshutil.WshRpc, data wshrpc.CommandDagMergeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dagmerge", data, opts)
	return err
}

// command "dagmergecontinue", wshserver.DagMergeContinueCommand
func DagMergeContinueCommand(w *wshutil.WshRpc, data wshrpc.CommandDagMergeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dagmergecontinue", data, opts)
	return err
}

// command "dagplanpreview", wshserver.DagPlanPreviewCommand
func DagPlanPreviewCommand(w *wshutil.WshRpc, data wshrpc.CommandDagPlanPreviewData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDagPlanPreviewRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDagPlanPreviewRtnData](w, "dagplanpreview", data, opts)
	return resp, err
}

// command "dagstatus", wshserver.DagStatusCommand
func DagStatusCommand(w *wshutil.WshRpc, data wshrpc.CommandDagStatusData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDagStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDagStatusRtnData](w, "dagstatus", data, opts)
	return resp, err
}

// command "dagsubmit", wshserver.DagSubmitCommand
func DagSubmitCommand(w *wshutil.WshRpc, data wshrpc.CommandDagSubmitData, opts *wshrpc.RpcOpts) (*waveobj.TaskGroup, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.TaskGroup](w, "dagsubmit", data, opts)
	return resp, err
}

// command "decidememorychange", wshserver.DecideMemoryChangeCommand
func DecideMemoryChangeCommand(w *wshutil.WshRpc, data wshrpc.CommandDecideMemoryChangeData, opts *wshrpc.RpcOpts) (*wshrpc.MemHygieneProject, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.MemHygieneProject](w, "decidememorychange", data, opts)
	return resp, err
}

// command "deleteagentsession", wshserver.DeleteAgentSessionCommand
func DeleteAgentSessionCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteAgentSessionData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deleteagentsession", data, opts)
	return err
}

// command "deleteblock", wshserver.DeleteBlockCommand
func DeleteBlockCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteBlockData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deleteblock", data, opts)
	return err
}

// command "deletechannel", wshserver.DeleteChannelCommand
func DeleteChannelCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteChannelData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deletechannel", data, opts)
	return err
}

// command "deleteproject", wshserver.DeleteProjectCommand
func DeleteProjectCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteProjectData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "deleteproject", data, opts)
	return err
}

// command "detachdossieredge", wshserver.DetachDossierEdgeCommand
func DetachDossierEdgeCommand(w *wshutil.WshRpc, data wshrpc.CommandDossierEdgeData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "detachdossieredge", data, opts)
	return err
}

// command "dismissdetached", wshserver.DismissDetachedCommand
func DismissDetachedCommand(w *wshutil.WshRpc, data wshrpc.CommandDismissDetachedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "dismissdetached", data, opts)
	return err
}

// command "doccompile", wshserver.DocCompileCommand
func DocCompileCommand(w *wshutil.WshRpc, data wshrpc.CommandDocCompileData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDocCompileRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDocCompileRtnData](w, "doccompile", data, opts)
	return resp, err
}

// command "docpdffind", wshserver.DocPdfFindCommand
func DocPdfFindCommand(w *wshutil.WshRpc, data wshrpc.CommandDocPdfFindData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDocPdfFindRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDocPdfFindRtnData](w, "docpdffind", data, opts)
	return resp, err
}

// command "dumestatus", wshserver.DumeStatusCommand
func DumeStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.DumeStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.DumeStatusData](w, "dumestatus", nil, opts)
	return resp, err
}

// command "effortauto", wshserver.EffortAutoCommand
func EffortAutoCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortAutoData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortAutoRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortAutoRtnData](w, "effortauto", data, opts)
	return resp, err
}

// command "effortbackfillbase", wshserver.EffortBackfillBaseCommand
func EffortBackfillBaseCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortBackfillBaseData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortBackfillBaseRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortBackfillBaseRtnData](w, "effortbackfillbase", data, opts)
	return resp, err
}

// command "effortbackfillproposed", wshserver.EffortBackfillProposedCommand
func EffortBackfillProposedCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortBackfillProposedRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortBackfillProposedRtnData](w, "effortbackfillproposed", nil, opts)
	return resp, err
}

// command "effortchunkdrift", wshserver.EffortChunkDriftCommand
func EffortChunkDriftCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortChunkDriftData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortChunkDriftRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortChunkDriftRtnData](w, "effortchunkdrift", data, opts)
	return resp, err
}

// command "effortconductoract", wshserver.EffortConductorActCommand
func EffortConductorActCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortConductorActData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "effortconductoract", data, opts)
	return err
}

// command "effortconductorseed", wshserver.EffortConductorSeedCommand
func EffortConductorSeedCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortConductorSeedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "effortconductorseed", data, opts)
	return err
}

// command "effortcreate", wshserver.EffortCreateCommand
func EffortCreateCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortCreateData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortCreateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortCreateRtnData](w, "effortcreate", data, opts)
	return resp, err
}

// command "effortdelete", wshserver.EffortDeleteCommand
func EffortDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortDeleteData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "effortdelete", data, opts)
	return err
}

// command "effortfinish", wshserver.EffortFinishCommand
func EffortFinishCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortFinishData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "effortfinish", data, opts)
	return err
}

// command "effortget", wshserver.EffortGetCommand
func EffortGetCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortGetData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortGetRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortGetRtnData](w, "effortget", data, opts)
	return resp, err
}

// command "efforthandoff", wshserver.EffortHandoffCommand
func EffortHandoffCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortHandoffData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "efforthandoff", data, opts)
	return err
}

// command "effortlist", wshserver.EffortListCommand
func EffortListCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortListData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortListRtnData](w, "effortlist", data, opts)
	return resp, err
}

// command "effortmerge", wshserver.EffortMergeCommand
func EffortMergeCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortMergeData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortMergeRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortMergeRtnData](w, "effortmerge", data, opts)
	return resp, err
}

// command "effortmutate", wshserver.EffortMutateCommand
func EffortMutateCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortMutateData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortMutateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortMutateRtnData](w, "effortmutate", data, opts)
	return resp, err
}

// command "effortpin", wshserver.EffortPinCommand
func EffortPinCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortPinData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortPinRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortPinRtnData](w, "effortpin", data, opts)
	return resp, err
}

// command "effortreground", wshserver.EffortRegroundCommand
func EffortRegroundCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortRegroundData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "effortreground", data, opts)
	return resp, err
}

// command "effortstale", wshserver.EffortStaleCommand
func EffortStaleCommand(w *wshutil.WshRpc, data wshrpc.CommandEffortStaleData, opts *wshrpc.RpcOpts) (*wshrpc.CommandEffortStaleRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandEffortStaleRtnData](w, "effortstale", data, opts)
	return resp, err
}

// command "ensurenofolder", wshserver.EnsureNoFolderCommand
func EnsureNoFolderCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wshrpc.CommandEnsureNoFolderRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandEnsureNoFolderRtnData](w, "ensurenofolder", nil, opts)
	return resp, err
}

// command "eventpublish", wshserver.EventPublishCommand
func EventPublishCommand(w *wshutil.WshRpc, data wps.WaveEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventpublish", data, opts)
	return err
}

// command "eventreadhistory", wshserver.EventReadHistoryCommand
func EventReadHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandEventReadHistoryData, opts *wshrpc.RpcOpts) ([]*wps.WaveEvent, error) {
	resp, err := sendRpcRequestCallHelper[[]*wps.WaveEvent](w, "eventreadhistory", data, opts)
	return resp, err
}

// command "eventrecv", wshserver.EventRecvCommand
func EventRecvCommand(w *wshutil.WshRpc, data wps.WaveEvent, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventrecv", data, opts)
	return err
}

// command "eventsub", wshserver.EventSubCommand
func EventSubCommand(w *wshutil.WshRpc, data wps.SubscriptionRequest, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventsub", data, opts)
	return err
}

// command "eventunsub", wshserver.EventUnsubCommand
func EventUnsubCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "eventunsub", data, opts)
	return err
}

// command "filecreate", wshserver.FileCreateCommand
func FileCreateCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filecreate", data, opts)
	return err
}

// command "filedelete", wshserver.FileDeleteCommand
func FileDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filedelete", data, opts)
	return err
}

// command "filedropwrite", wshserver.FileDropWriteCommand
func FileDropWriteCommand(w *wshutil.WshRpc, data wshrpc.CommandFileDropWriteData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "filedropwrite", data, opts)
	return resp, err
}

// command "fileinfo", wshserver.FileInfoCommand
func FileInfoCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "fileinfo", data, opts)
	return resp, err
}

// command "filejoin", wshserver.FileJoinCommand
func FileJoinCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "filejoin", data, opts)
	return resp, err
}

// command "filemkdir", wshserver.FileMkdirCommand
func FileMkdirCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filemkdir", data, opts)
	return err
}

// command "filemove", wshserver.FileMoveCommand
func FileMoveCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filemove", data, opts)
	return err
}

// command "fileread", wshserver.FileReadCommand
func FileReadCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) (*wshrpc.FileData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileData](w, "fileread", data, opts)
	return resp, err
}

// command "filewrite", wshserver.FileWriteCommand
func FileWriteCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "filewrite", data, opts)
	return err
}

// command "findprojectfolders", wshserver.FindProjectFoldersCommand
func FindProjectFoldersCommand(w *wshutil.WshRpc, data wshrpc.CommandFindProjectFoldersData, opts *wshrpc.RpcOpts) (*wshrpc.CommandFindProjectFoldersRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandFindProjectFoldersRtnData](w, "findprojectfolders", data, opts)
	return resp, err
}

// command "fixmemorylint", wshserver.FixMemoryLintCommand
func FixMemoryLintCommand(w *wshutil.WshRpc, data wshrpc.CommandFixMemoryLintData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "fixmemorylint", data, opts)
	return err
}

// command "forkagentsession", wshserver.ForkAgentSessionCommand
func ForkAgentSessionCommand(w *wshutil.WshRpc, data wshrpc.CommandForkAgentSessionData, opts *wshrpc.RpcOpts) (*wshrpc.CommandForkAgentSessionRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandForkAgentSessionRtnData](w, "forkagentsession", data, opts)
	return resp, err
}

// command "getagenttranscript", wshserver.GetAgentTranscriptCommand
func GetAgentTranscriptCommand(w *wshutil.WshRpc, data wshrpc.CommandGetAgentTranscriptData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetAgentTranscriptRtnData](w, "getagenttranscript", data, opts)
	return resp, err
}

// command "getallbadges", wshserver.GetAllBadgesCommand
func GetAllBadgesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]baseds.BadgeEvent, error) {
	resp, err := sendRpcRequestCallHelper[[]baseds.BadgeEvent](w, "getallbadges", nil, opts)
	return resp, err
}

// command "getattention", wshserver.GetAttentionCommand
func GetAttentionCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetAttentionRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetAttentionRtnData](w, "getattention", nil, opts)
	return resp, err
}

// command "getbackgroundagents", wshserver.GetBackgroundAgentsCommand
func GetBackgroundAgentsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetBackgroundAgentsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetBackgroundAgentsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetBackgroundAgentsRtnData](w, "getbackgroundagents", data, opts)
	return resp, err
}

// command "getcachestatus", wshserver.GetCacheStatusCommand
func GetCacheStatusCommand(w *wshutil.WshRpc, data wshrpc.CommandGetCacheStatusData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetCacheStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetCacheStatusRtnData](w, "getcachestatus", data, opts)
	return resp, err
}

// command "getchannelmessages", wshserver.GetChannelMessagesCommand
func GetChannelMessagesCommand(w *wshutil.WshRpc, data wshrpc.CommandGetChannelMessagesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetChannelMessagesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetChannelMessagesRtnData](w, "getchannelmessages", data, opts)
	return resp, err
}

// command "getchannelrunchanges", wshserver.GetChannelRunChangesCommand
func GetChannelRunChangesCommand(w *wshutil.WshRpc, data wshrpc.CommandGetChannelRunChangesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetChannelRunChangesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetChannelRunChangesRtnData](w, "getchannelrunchanges", data, opts)
	return resp, err
}

// command "getchannelruns", wshserver.GetChannelRunsCommand
func GetChannelRunsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetChannelRunsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetChannelRunsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetChannelRunsRtnData](w, "getchannelruns", data, opts)
	return resp, err
}

// command "getchannels", wshserver.GetChannelsCommand
func GetChannelsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetChannelsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetChannelsRtnData](w, "getchannels", nil, opts)
	return resp, err
}

// command "getclaudelivecommands", wshserver.GetClaudeLiveCommandsCommand
func GetClaudeLiveCommandsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetClaudeLiveCommandsData, opts *wshrpc.RpcOpts) ([]wshrpc.ClaudeCommandInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.ClaudeCommandInfo](w, "getclaudelivecommands", data, opts)
	return resp, err
}

// command "getclaudequota", wshserver.GetClaudeQuotaCommand
func GetClaudeQuotaCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetClaudeQuotaRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetClaudeQuotaRtnData](w, "getclaudequota", nil, opts)
	return resp, err
}

// command "getclaudesession", wshserver.GetClaudeSessionCommand
func GetClaudeSessionCommand(w *wshutil.WshRpc, data wshrpc.CommandGetClaudeSessionData, opts *wshrpc.RpcOpts) (wshrpc.ClaudeSessionSnapshot, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.ClaudeSessionSnapshot](w, "getclaudesession", data, opts)
	return resp, err
}

// command "getclaudesettings", wshserver.GetClaudeSettingsCommand
func GetClaudeSettingsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetClaudeSettingsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetClaudeSettingsRtnData](w, "getclaudesettings", nil, opts)
	return resp, err
}

// command "getconsumers", wshserver.GetConsumersCommand
func GetConsumersCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetConsumersRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetConsumersRtnData](w, "getconsumers", nil, opts)
	return resp, err
}

// command "getcontextbreakdown", wshserver.GetContextBreakdownCommand
func GetContextBreakdownCommand(w *wshutil.WshRpc, data wshrpc.CommandGetContextBreakdownData, opts *wshrpc.RpcOpts) (*wshrpc.ContextBreakdown, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ContextBreakdown](w, "getcontextbreakdown", data, opts)
	return resp, err
}

// command "getdossier", wshserver.GetDossierCommand
func GetDossierCommand(w *wshutil.WshRpc, data wshrpc.CommandGetDossierData, opts *wshrpc.RpcOpts) (*wshrpc.DossierDetail, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.DossierDetail](w, "getdossier", data, opts)
	return resp, err
}

// command "getfullconfig", wshserver.GetFullConfigCommand
func GetFullConfigCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wconfig.FullConfigType, error) {
	resp, err := sendRpcRequestCallHelper[wconfig.FullConfigType](w, "getfullconfig", nil, opts)
	return resp, err
}

// command "getglobalprofile", wshserver.GetGlobalProfileCommand
func GetGlobalProfileCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*waveobj.JarvisProfile, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.JarvisProfile](w, "getglobalprofile", nil, opts)
	return resp, err
}

// command "getjarvisprofile", wshserver.GetJarvisProfileCommand
func GetJarvisProfileCommand(w *wshutil.WshRpc, data wshrpc.CommandGetJarvisProfileData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetJarvisProfileRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetJarvisProfileRtnData](w, "getjarvisprofile", data, opts)
	return resp, err
}

// command "getjobqueue", wshserver.GetJobQueueCommand
func GetJobQueueCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.JobQueueData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.JobQueueData](w, "getjobqueue", nil, opts)
	return resp, err
}

// command "getlatestresume", wshserver.GetLatestResumeCommand
func GetLatestResumeCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetLatestResumeRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetLatestResumeRtnData](w, "getlatestresume", nil, opts)
	return resp, err
}

// command "getmachinestats", wshserver.GetMachineStatsCommand
func GetMachineStatsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.MachineStatsData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.MachineStatsData](w, "getmachinestats", nil, opts)
	return resp, err
}

// command "getmeta", wshserver.GetMetaCommand
func GetMetaCommand(w *wshutil.WshRpc, data wshrpc.CommandGetMetaData, opts *wshrpc.RpcOpts) (waveobj.MetaMapType, error) {
	resp, err := sendRpcRequestCallHelper[waveobj.MetaMapType](w, "getmeta", data, opts)
	return resp, err
}

// command "getprojectactivity", wshserver.GetProjectActivityCommand
func GetProjectActivityCommand(w *wshutil.WshRpc, data wshrpc.CommandGetProjectActivityData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetProjectActivityRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetProjectActivityRtnData](w, "getprojectactivity", data, opts)
	return resp, err
}

// command "getrecentsessions", wshserver.GetRecentSessionsCommand
func GetRecentSessionsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetRecentSessionsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetRecentSessionsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetRecentSessionsRtnData](w, "getrecentsessions", data, opts)
	return resp, err
}

// command "getrtinfo", wshserver.GetRTInfoCommand
func GetRTInfoCommand(w *wshutil.WshRpc, data wshrpc.CommandGetRTInfoData, opts *wshrpc.RpcOpts) (*waveobj.ObjRTInfo, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.ObjRTInfo](w, "getrtinfo", data, opts)
	return resp, err
}

// command "getrun", wshserver.GetRunCommand
func GetRunCommand(w *wshutil.WshRpc, data wshrpc.CommandGetRunData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetRunRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetRunRtnData](w, "getrun", data, opts)
	return resp, err
}

// command "getsecretsnames", wshserver.GetSecretsNamesCommand
func GetSecretsNamesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "getsecretsnames", nil, opts)
	return resp, err
}

// command "getsessionburn", wshserver.GetSessionBurnCommand
func GetSessionBurnCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSessionBurnData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSessionBurnRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSessionBurnRtnData](w, "getsessionburn", data, opts)
	return resp, err
}

// command "getsessiongroup", wshserver.GetSessionGroupCommand
func GetSessionGroupCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSessionGroupData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSessionGroupRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSessionGroupRtnData](w, "getsessiongroup", data, opts)
	return resp, err
}

// command "getsessionpeek", wshserver.GetSessionPeekCommand
func GetSessionPeekCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSessionPeekData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSessionPeekRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSessionPeekRtnData](w, "getsessionpeek", data, opts)
	return resp, err
}

// command "getsessionsactivity", wshserver.GetSessionsActivityCommand
func GetSessionsActivityCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSessionsActivityData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSessionsActivityRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSessionsActivityRtnData](w, "getsessionsactivity", data, opts)
	return resp, err
}

// command "getsessionusage", wshserver.GetSessionUsageCommand
func GetSessionUsageCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSessionUsageData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSessionUsageRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSessionUsageRtnData](w, "getsessionusage", data, opts)
	return resp, err
}

// command "getstorage", wshserver.GetStorageCommand
func GetStorageCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*storage.StorageReport, error) {
	resp, err := sendRpcRequestCallHelper[*storage.StorageReport](w, "getstorage", nil, opts)
	return resp, err
}

// command "getstoragestate", wshserver.GetStorageStateCommand
func GetStorageStateCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*storage.StorageState, error) {
	resp, err := sendRpcRequestCallHelper[*storage.StorageState](w, "getstoragestate", nil, opts)
	return resp, err
}

// command "getsubagentcosts", wshserver.GetSubagentCostsCommand
func GetSubagentCostsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSubagentCostsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSubagentCostsRtnData](w, "getsubagentcosts", nil, opts)
	return resp, err
}

// command "getsubagents", wshserver.GetSubagentsCommand
func GetSubagentsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetSubagentsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetSubagentsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetSubagentsRtnData](w, "getsubagents", data, opts)
	return resp, err
}

// command "gettranscriptusage", wshserver.GetTranscriptUsageCommand
func GetTranscriptUsageCommand(w *wshutil.WshRpc, data wshrpc.CommandGetTranscriptUsageData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetTranscriptUsageRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetTranscriptUsageRtnData](w, "gettranscriptusage", data, opts)
	return resp, err
}

// command "getusageinsights", wshserver.GetUsageInsightsCommand
func GetUsageInsightsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.UsageInsights, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UsageInsights](w, "getusageinsights", nil, opts)
	return resp, err
}

// command "getusagestats", wshserver.GetUsageStatsCommand
func GetUsageStatsCommand(w *wshutil.WshRpc, data wshrpc.CommandGetUsageStatsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetUsageStatsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetUsageStatsRtnData](w, "getusagestats", data, opts)
	return resp, err
}

// command "getverifystate", wshserver.GetVerifyStateCommand
func GetVerifyStateCommand(w *wshutil.WshRpc, data wshrpc.CommandVerifyStateData, opts *wshrpc.RpcOpts) (*wshrpc.VerifyStateData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.VerifyStateData](w, "getverifystate", data, opts)
	return resp, err
}

// command "getwindowtokens", wshserver.GetWindowTokensCommand
func GetWindowTokensCommand(w *wshutil.WshRpc, data wshrpc.CommandGetWindowTokensData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetWindowTokensRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetWindowTokensRtnData](w, "getwindowtokens", data, opts)
	return resp, err
}

// command "getworkercapacity", wshserver.GetWorkerCapacityCommand
func GetWorkerCapacityCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetWorkerCapacityRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetWorkerCapacityRtnData](w, "getworkercapacity", nil, opts)
	return resp, err
}

// command "gitaccountadd", wshserver.GitAccountAddCommand
func GitAccountAddCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountAddData, opts *wshrpc.RpcOpts) (*wshrpc.GitAccountData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitAccountData](w, "gitaccountadd", data, opts)
	return resp, err
}

// command "gitaccountaddroot", wshserver.GitAccountAddRootCommand
func GitAccountAddRootCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountRootData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountaddroot", data, opts)
	return err
}

// command "gitaccountchecktoken", wshserver.GitAccountCheckTokenCommand
func GitAccountCheckTokenCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountTokenData, opts *wshrpc.RpcOpts) (*wshrpc.GitHubUserData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitHubUserData](w, "gitaccountchecktoken", data, opts)
	return resp, err
}

// command "gitaccountfix", wshserver.GitAccountFixCommand
func GitAccountFixCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountFixData, opts *wshrpc.RpcOpts) (*wshrpc.GitAccountFixRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitAccountFixRtnData](w, "gitaccountfix", data, opts)
	return resp, err
}

// command "gitaccountlist", wshserver.GitAccountListCommand
func GitAccountListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.GitAccountListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitAccountListRtnData](w, "gitaccountlist", nil, opts)
	return resp, err
}

// command "gitaccountremove", wshserver.GitAccountRemoveCommand
func GitAccountRemoveCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountLoginData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountremove", data, opts)
	return err
}

// command "gitaccountremoveroot", wshserver.GitAccountRemoveRootCommand
func GitAccountRemoveRootCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountRootData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountremoveroot", data, opts)
	return err
}

// command "gitaccountscan", wshserver.GitAccountScanCommand
func GitAccountScanCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.GitAccountScanRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitAccountScanRtnData](w, "gitaccountscan", nil, opts)
	return resp, err
}

// command "gitaccountsetdefault", wshserver.GitAccountSetDefaultCommand
func GitAccountSetDefaultCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountLoginData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountsetdefault", data, opts)
	return err
}

// command "gitaccountsettoken", wshserver.GitAccountSetTokenCommand
func GitAccountSetTokenCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountTokenData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountsettoken", data, opts)
	return err
}

// command "gitaccounttokenstate", wshserver.GitAccountTokenStateCommand
func GitAccountTokenStateCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountLoginData, opts *wshrpc.RpcOpts) (*wshrpc.GitAccountTokenStateData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.GitAccountTokenStateData](w, "gitaccounttokenstate", data, opts)
	return resp, err
}

// command "gitaccountupdate", wshserver.GitAccountUpdateCommand
func GitAccountUpdateCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAccountUpdateData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "gitaccountupdate", data, opts)
	return err
}

// command "gitagentedits", wshserver.GitAgentEditsCommand
func GitAgentEditsCommand(w *wshutil.WshRpc, data wshrpc.CommandGitAgentEditsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitAgentEditsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitAgentEditsRtnData](w, "gitagentedits", data, opts)
	return resp, err
}

// command "gitblame", wshserver.GitBlameCommand
func GitBlameCommand(w *wshutil.WshRpc, data wshrpc.CommandGitBlameData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitBlameRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitBlameRtnData](w, "gitblame", data, opts)
	return resp, err
}

// command "gitbranchcounts", wshserver.GitBranchCountsCommand
func GitBranchCountsCommand(w *wshutil.WshRpc, data wshrpc.CommandGitBranchCountsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitBranchCountsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitBranchCountsRtnData](w, "gitbranchcounts", data, opts)
	return resp, err
}

// command "gitchanges", wshserver.GitChangesCommand
func GitChangesCommand(w *wshutil.WshRpc, data wshrpc.CommandGitChangesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitChangesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitChangesRtnData](w, "gitchanges", data, opts)
	return resp, err
}

// command "gitcommit", wshserver.GitCommitCommand
func GitCommitCommand(w *wshutil.WshRpc, data wshrpc.CommandGitCommitData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitCommitRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitCommitRtnData](w, "gitcommit", data, opts)
	return resp, err
}

// command "gitcommitchanges", wshserver.GitCommitChangesCommand
func GitCommitChangesCommand(w *wshutil.WshRpc, data wshrpc.CommandGitCommitChangesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitCommitChangesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitCommitChangesRtnData](w, "gitcommitchanges", data, opts)
	return resp, err
}

// command "gitcommitmessage", wshserver.GitCommitMessageCommand
func GitCommitMessageCommand(w *wshutil.WshRpc, data wshrpc.CommandGitCommitMessageData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitCommitMessageRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitCommitMessageRtnData](w, "gitcommitmessage", data, opts)
	return resp, err
}

// command "gitcomparechanges", wshserver.GitCompareChangesCommand
func GitCompareChangesCommand(w *wshutil.WshRpc, data wshrpc.CommandGitCompareChangesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitCompareChangesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitCompareChangesRtnData](w, "gitcomparechanges", data, opts)
	return resp, err
}

// command "gitdivergence", wshserver.GitDivergenceCommand
func GitDivergenceCommand(w *wshutil.WshRpc, data wshrpc.CommandGitDivergenceData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitDivergenceRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitDivergenceRtnData](w, "gitdivergence", data, opts)
	return resp, err
}

// command "gitfetch", wshserver.GitFetchCommand
func GitFetchCommand(w *wshutil.WshRpc, data wshrpc.CommandGitFetchData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitFetchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitFetchRtnData](w, "gitfetch", data, opts)
	return resp, err
}

// command "gitfileatref", wshserver.GitFileAtRefCommand
func GitFileAtRefCommand(w *wshutil.WshRpc, data wshrpc.CommandGitFileAtRefData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitFileAtRefRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitFileAtRefRtnData](w, "gitfileatref", data, opts)
	return resp, err
}

// command "gitgrep", wshserver.GitGrepCommand
func GitGrepCommand(w *wshutil.WshRpc, data wshrpc.CommandGitGrepData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitGrepRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitGrepRtnData](w, "gitgrep", data, opts)
	return resp, err
}

// command "githistory", wshserver.GitHistoryCommand
func GitHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandGitHistoryData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitHistoryRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitHistoryRtnData](w, "githistory", data, opts)
	return resp, err
}

// command "gitlistfiles", wshserver.GitListFilesCommand
func GitListFilesCommand(w *wshutil.WshRpc, data wshrpc.CommandGitListFilesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitListFilesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitListFilesRtnData](w, "gitlistfiles", data, opts)
	return resp, err
}

// command "gitlistignoreddir", wshserver.GitListIgnoredDirCommand
func GitListIgnoredDirCommand(w *wshutil.WshRpc, data wshrpc.CommandGitListIgnoredDirData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitListIgnoredDirRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitListIgnoredDirRtnData](w, "gitlistignoreddir", data, opts)
	return resp, err
}

// command "gitlistworktrees", wshserver.GitListWorktreesCommand
func GitListWorktreesCommand(w *wshutil.WshRpc, data wshrpc.CommandGitListWorktreesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitListWorktreesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitListWorktreesRtnData](w, "gitlistworktrees", data, opts)
	return resp, err
}

// command "gitpatch", wshserver.GitPatchCommand
func GitPatchCommand(w *wshutil.WshRpc, data wshrpc.CommandGitPatchData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitPatchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitPatchRtnData](w, "gitpatch", data, opts)
	return resp, err
}

// command "gitpull", wshserver.GitPullCommand
func GitPullCommand(w *wshutil.WshRpc, data wshrpc.CommandGitSyncData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitSyncRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitSyncRtnData](w, "gitpull", data, opts)
	return resp, err
}

// command "gitpush", wshserver.GitPushCommand
func GitPushCommand(w *wshutil.WshRpc, data wshrpc.CommandGitSyncData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitSyncRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitSyncRtnData](w, "gitpush", data, opts)
	return resp, err
}

// command "gitreviewpatch", wshserver.GitReviewPatchCommand
func GitReviewPatchCommand(w *wshutil.WshRpc, data wshrpc.CommandGitReviewPatchData, opts *wshrpc.RpcOpts) (*wshrpc.CommandGitReviewPatchRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGitReviewPatchRtnData](w, "gitreviewpatch", data, opts)
	return resp, err
}

// command "htmlpreviewserve", wshserver.HtmlPreviewServeCommand
func HtmlPreviewServeCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "htmlpreviewserve", data, opts)
	return resp, err
}

// command "jarvisctx", wshserver.JarvisCtxCommand
func JarvisCtxCommand(w *wshutil.WshRpc, data wshrpc.CommandJarvisCtxData, opts *wshrpc.RpcOpts) (*wshrpc.CommandJarvisCtxRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandJarvisCtxRtnData](w, "jarvisctx", data, opts)
	return resp, err
}

// command "jarvisrunevents", wshserver.JarvisRunEventsCommand
func JarvisRunEventsCommand(w *wshutil.WshRpc, data wshrpc.CommandJarvisRunEventsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandJarvisRunEventsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandJarvisRunEventsRtnData](w, "jarvisrunevents", data, opts)
	return resp, err
}

// command "jarvisstate", wshserver.JarvisStateCommand
func JarvisStateCommand(w *wshutil.WshRpc, data wshrpc.CommandJarvisStateData, opts *wshrpc.RpcOpts) (*wshrpc.CommandJarvisStateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandJarvisStateRtnData](w, "jarvisstate", data, opts)
	return resp, err
}

// command "jarvisstatus", wshserver.JarvisStatusCommand
func JarvisStatusCommand(w *wshutil.WshRpc, data wshrpc.CommandJarvisStatusData, opts *wshrpc.RpcOpts) (*wshrpc.CommandJarvisStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandJarvisStatusRtnData](w, "jarvisstatus", data, opts)
	return resp, err
}

// command "jobpeaksforget", wshserver.JobPeaksForgetCommand
func JobPeaksForgetCommand(w *wshutil.WshRpc, data wshrpc.CommandJobPeaksForgetData, opts *wshrpc.RpcOpts) (*wshrpc.JobPeaksForgetResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.JobPeaksForgetResult](w, "jobpeaksforget", data, opts)
	return resp, err
}

// command "jobqueuerunnow", wshserver.JobQueueRunNowCommand
func JobQueueRunNowCommand(w *wshutil.WshRpc, data wshrpc.CommandJobQueueActData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobqueuerunnow", data, opts)
	return err
}

// command "jobqueueskip", wshserver.JobQueueSkipCommand
func JobQueueSkipCommand(w *wshutil.WshRpc, data wshrpc.CommandJobQueueActData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobqueueskip", data, opts)
	return err
}

// command "jobslot", wshserver.JobSlotCommand
func JobSlotCommand(w *wshutil.WshRpc, data wshrpc.CommandJobSlotData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.JobSlotUpdate] {
	return sendRpcRequestResponseStreamHelper[wshrpc.JobSlotUpdate](w, "jobslot", data, opts)
}

// command "jobslothold", wshserver.JobSlotHoldCommand
func JobSlotHoldCommand(w *wshutil.WshRpc, data wshrpc.CommandJobSlotHoldData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "jobslothold", data, opts)
	return err
}

// command "landrun", wshserver.LandRunCommand
func LandRunCommand(w *wshutil.WshRpc, data wshrpc.CommandLandRunData, opts *wshrpc.RpcOpts) (*waveobj.RunLand, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.RunLand](w, "landrun", data, opts)
	return resp, err
}

// command "learnaccepted", wshserver.LearnAcceptedCommand
func LearnAcceptedCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandLearnAcceptedRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandLearnAcceptedRtnData](w, "learnaccepted", nil, opts)
	return resp, err
}

// command "learnamend", wshserver.LearnAmendCommand
func LearnAmendCommand(w *wshutil.WshRpc, data wshrpc.CommandLearnAmendData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "learnamend", data, opts)
	return err
}

// command "learndecide", wshserver.LearnDecideCommand
func LearnDecideCommand(w *wshutil.WshRpc, data wshrpc.CommandLearnDecideData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "learndecide", data, opts)
	return err
}

// command "learnkeys", wshserver.LearnKeysCommand
func LearnKeysCommand(w *wshutil.WshRpc, data wshrpc.CommandLearnKeysData, opts *wshrpc.RpcOpts) ([]wshrpc.LearnKey, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.LearnKey](w, "learnkeys", data, opts)
	return resp, err
}

// command "learnnote", wshserver.LearnNoteCommand
func LearnNoteCommand(w *wshutil.WshRpc, data wshrpc.CommandLearnNoteData, opts *wshrpc.RpcOpts) (*wshrpc.CommandLearnNoteRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandLearnNoteRtnData](w, "learnnote", data, opts)
	return resp, err
}

// command "listalldevservers", wshserver.ListAllDevServersCommand
func ListAllDevServersCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListDevServersRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListDevServersRtnData](w, "listalldevservers", nil, opts)
	return resp, err
}

// command "listbranches", wshserver.ListBranchesCommand
func ListBranchesCommand(w *wshutil.WshRpc, data wshrpc.CommandListBranchesData, opts *wshrpc.RpcOpts) (wshrpc.CommandListBranchesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandListBranchesRtnData](w, "listbranches", data, opts)
	return resp, err
}

// command "listcanvases", wshserver.ListCanvasesCommand
func ListCanvasesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]storage.StorageCanvas, error) {
	resp, err := sendRpcRequestCallHelper[[]storage.StorageCanvas](w, "listcanvases", nil, opts)
	return resp, err
}

// command "listcanvassessions", wshserver.ListCanvasSessionsCommand
func ListCanvasSessionsCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) ([]wshrpc.SessionActivity, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.SessionActivity](w, "listcanvassessions", data, opts)
	return resp, err
}

// command "listclaudecommands", wshserver.ListClaudeCommandsCommand
func ListClaudeCommandsCommand(w *wshutil.WshRpc, data wshrpc.CommandListClaudeCommandsData, opts *wshrpc.RpcOpts) ([]wshrpc.ClaudeCommandInfo, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.ClaudeCommandInfo](w, "listclaudecommands", data, opts)
	return resp, err
}

// command "listdetached", wshserver.ListDetachedCommand
func ListDetachedCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListDetachedRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListDetachedRtnData](w, "listdetached", nil, opts)
	return resp, err
}

// command "listdetachededges", wshserver.ListDetachedEdgesCommand
func ListDetachedEdgesCommand(w *wshutil.WshRpc, data wshrpc.CommandListDetachedEdgesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandListDetachedEdgesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListDetachedEdgesRtnData](w, "listdetachededges", data, opts)
	return resp, err
}

// command "listdevservers", wshserver.ListDevServersCommand
func ListDevServersCommand(w *wshutil.WshRpc, data wshrpc.CommandListDevServersData, opts *wshrpc.RpcOpts) (*wshrpc.CommandListDevServersRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListDevServersRtnData](w, "listdevservers", data, opts)
	return resp, err
}

// command "listharnesses", wshserver.ListHarnessesCommand
func ListHarnessesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListHarnessesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListHarnessesRtnData](w, "listharnesses", nil, opts)
	return resp, err
}

// command "listmemoryhygiene", wshserver.ListMemoryHygieneCommand
func ListMemoryHygieneCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListMemoryHygieneRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListMemoryHygieneRtnData](w, "listmemoryhygiene", nil, opts)
	return resp, err
}

// command "listrefusedroutes", wshserver.ListRefusedRoutesCommand
func ListRefusedRoutesCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListRefusedRoutesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListRefusedRoutesRtnData](w, "listrefusedroutes", nil, opts)
	return resp, err
}

// command "listtaskdossiers", wshserver.ListTaskDossiersCommand
func ListTaskDossiersCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandListTaskDossiersRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandListTaskDossiersRtnData](w, "listtaskdossiers", nil, opts)
	return resp, err
}

// command "message", wshserver.MessageCommand
func MessageCommand(w *wshutil.WshRpc, data wshrpc.CommandMessageData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "message", data, opts)
	return err
}

// command "noteadd", wshserver.NoteAddCommand
func NoteAddCommand(w *wshutil.WshRpc, data wshrpc.CommandNoteAddData, opts *wshrpc.RpcOpts) (*waveobj.UserNote, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.UserNote](w, "noteadd", data, opts)
	return resp, err
}

// command "notedelete", wshserver.NoteDeleteCommand
func NoteDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandNoteDeleteData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "notedelete", data, opts)
	return err
}

// command "notelist", wshserver.NoteListCommand
func NoteListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]*waveobj.UserNote, error) {
	resp, err := sendRpcRequestCallHelper[[]*waveobj.UserNote](w, "notelist", nil, opts)
	return resp, err
}

// command "noteupdate", wshserver.NoteUpdateCommand
func NoteUpdateCommand(w *wshutil.WshRpc, data wshrpc.CommandNoteUpdateData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "noteupdate", data, opts)
	return err
}

// command "notify", wshserver.NotifyCommand
func NotifyCommand(w *wshutil.WshRpc, data wshrpc.NotifyCommandData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "notify", data, opts)
	return err
}

// command "pairbrief", wshserver.PairBriefCommand
func PairBriefCommand(w *wshutil.WshRpc, data wshrpc.CommandPairBriefData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairBriefRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairBriefRtnData](w, "pairbrief", data, opts)
	return resp, err
}

// command "paircloseworker", wshserver.PairCloseWorkerCommand
func PairCloseWorkerCommand(w *wshutil.WshRpc, data wshrpc.CommandPairCloseWorkerData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairCloseWorkerRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairCloseWorkerRtnData](w, "paircloseworker", data, opts)
	return resp, err
}

// command "paircontext", wshserver.PairContextCommand
func PairContextCommand(w *wshutil.WshRpc, data wshrpc.CommandPairContextData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairContextRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairContextRtnData](w, "paircontext", data, opts)
	return resp, err
}

// command "pairestimate", wshserver.PairEstimateCommand
func PairEstimateCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairEstimateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairEstimateRtnData](w, "pairestimate", nil, opts)
	return resp, err
}

// command "pairget", wshserver.PairGetCommand
func PairGetCommand(w *wshutil.WshRpc, data wshrpc.CommandPairGetData, opts *wshrpc.RpcOpts) (*wshrpc.PairView, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PairView](w, "pairget", data, opts)
	return resp, err
}

// command "pairhistory", wshserver.PairHistoryCommand
func PairHistoryCommand(w *wshutil.WshRpc, data wshrpc.CommandPairHistoryData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairListRtnData](w, "pairhistory", data, opts)
	return resp, err
}

// command "pairjudgerequest", wshserver.PairJudgeRequestCommand
func PairJudgeRequestCommand(w *wshutil.WshRpc, data wshrpc.CommandPairJudgeRequestData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairJudgeRequestRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairJudgeRequestRtnData](w, "pairjudgerequest", data, opts)
	return resp, err
}

// command "pairlist", wshserver.PairListCommand
func PairListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandPairListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPairListRtnData](w, "pairlist", nil, opts)
	return resp, err
}

// command "pairpause", wshserver.PairPauseCommand
func PairPauseCommand(w *wshutil.WshRpc, data wshrpc.CommandPairPauseData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairpause", data, opts)
	return err
}

// command "pairresume", wshserver.PairResumeCommand
func PairResumeCommand(w *wshutil.WshRpc, data wshrpc.CommandPairGetData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairresume", data, opts)
	return err
}

// command "pairrunnow", wshserver.PairRunNowCommand
func PairRunNowCommand(w *wshutil.WshRpc, data wshrpc.CommandPairRunNowData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairrunnow", data, opts)
	return err
}

// command "pairsay", wshserver.PairSayCommand
func PairSayCommand(w *wshutil.WshRpc, data wshrpc.CommandPairSayData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairsay", data, opts)
	return err
}

// command "pairstart", wshserver.PairStartCommand
func PairStartCommand(w *wshutil.WshRpc, data wshrpc.CommandPairStartData, opts *wshrpc.RpcOpts) (*wshrpc.PairView, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PairView](w, "pairstart", data, opts)
	return resp, err
}

// command "pairunpair", wshserver.PairUnpairCommand
func PairUnpairCommand(w *wshutil.WshRpc, data wshrpc.CommandPairGetData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairunpair", data, opts)
	return err
}

// command "pairworkermessage", wshserver.PairWorkerMessageCommand
func PairWorkerMessageCommand(w *wshutil.WshRpc, data wshrpc.CommandPairWorkerMessageData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pairworkermessage", data, opts)
	return err
}

// command "path", wshserver.PathCommand
func PathCommand(w *wshutil.WshRpc, data wshrpc.PathCommandData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "path", data, opts)
	return resp, err
}

// command "pauserun", wshserver.PauseRunCommand
func PauseRunCommand(w *wshutil.WshRpc, data wshrpc.CommandPauseRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "pauserun", data, opts)
	return err
}

// command "peeragentsact", wshserver.PeerAgentsActCommand
func PeerAgentsActCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsActData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsActRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsActRtnData](w, "peeragentsact", data, opts)
	return resp, err
}

// command "peeragentsanswer", wshserver.PeerAgentsAnswerCommand
func PeerAgentsAnswerCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsAnswerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "peeragentsanswer", data, opts)
	return err
}

// command "peeragentsattach", wshserver.PeerAgentsAttachCommand
func PeerAgentsAttachCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsAttachData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsAttachRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsAttachRtnData](w, "peeragentsattach", data, opts)
	return resp, err
}

// command "peeragentsdownload", wshserver.PeerAgentsDownloadCommand
func PeerAgentsDownloadCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsDownloadData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsDownloadRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsDownloadRtnData](w, "peeragentsdownload", data, opts)
	return resp, err
}

// command "peeragentsfiles", wshserver.PeerAgentsFilesCommand
func PeerAgentsFilesCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsFilesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsFilesRtnData](w, "peeragentsfiles", data, opts)
	return resp, err
}

// command "peeragentsfollow", wshserver.PeerAgentsFollowCommand
func PeerAgentsFollowCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsReadData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.PeerTurn] {
	return sendRpcRequestResponseStreamHelper[wshrpc.PeerTurn](w, "peeragentsfollow", data, opts)
}

// command "peeragentslist", wshserver.PeerAgentsListCommand
func PeerAgentsListCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsListData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsListRtnData](w, "peeragentslist", data, opts)
	return resp, err
}

// command "peeragentspermit", wshserver.PeerAgentsPermitCommand
func PeerAgentsPermitCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsPermitData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "peeragentspermit", data, opts)
	return err
}

// command "peeragentsread", wshserver.PeerAgentsReadCommand
func PeerAgentsReadCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsReadData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsReadRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsReadRtnData](w, "peeragentsread", data, opts)
	return resp, err
}

// command "peeragentssend", wshserver.PeerAgentsSendCommand
func PeerAgentsSendCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsSendData, opts *wshrpc.RpcOpts) (*wshrpc.CommandAgentsSendRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandAgentsSendRtnData](w, "peeragentssend", data, opts)
	return resp, err
}

// command "peeragentsstart", wshserver.PeerAgentsStartCommand
func PeerAgentsStartCommand(w *wshutil.WshRpc, data wshrpc.CommandPeerAgentsStartData, opts *wshrpc.RpcOpts) (*wshrpc.CommandPeerAgentsStartRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandPeerAgentsStartRtnData](w, "peeragentsstart", data, opts)
	return resp, err
}

// command "peerlive", wshserver.PeerLiveCommand
func PeerLiveCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.PeerAgents, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.PeerAgents](w, "peerlive", nil, opts)
	return resp, err
}

// command "peeroff", wshserver.PeerOffCommand
func PeerOffCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.PeerStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PeerStatusData](w, "peeroff", nil, opts)
	return resp, err
}

// command "peeron", wshserver.PeerOnCommand
func PeerOnCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.PeerStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PeerStatusData](w, "peeron", nil, opts)
	return resp, err
}

// command "peerstartoptions", wshserver.PeerStartOptionsCommand
func PeerStartOptionsCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.PeerStartOptions, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PeerStartOptions](w, "peerstartoptions", data, opts)
	return resp, err
}

// command "peerstatus", wshserver.PeerStatusCommand
func PeerStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.PeerStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.PeerStatusData](w, "peerstatus", nil, opts)
	return resp, err
}

// command "postchannelmessage", wshserver.PostChannelMessageCommand
func PostChannelMessageCommand(w *wshutil.WshRpc, data wshrpc.CommandPostChannelMessageData, opts *wshrpc.RpcOpts) (*waveobj.ChannelMessage, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.ChannelMessage](w, "postchannelmessage", data, opts)
	return resp, err
}

// command "readvaultnote", wshserver.ReadVaultNoteCommand
func ReadVaultNoteCommand(w *wshutil.WshRpc, data wshrpc.CommandReadVaultNoteData, opts *wshrpc.RpcOpts) (*wshrpc.CommandReadVaultNoteRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandReadVaultNoteRtnData](w, "readvaultnote", data, opts)
	return resp, err
}

// command "recorddetached", wshserver.RecordDetachedCommand
func RecordDetachedCommand(w *wshutil.WshRpc, data wshrpc.CommandRecordDetachedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "recorddetached", data, opts)
	return err
}

// command "refreshclaudequota", wshserver.RefreshClaudeQuotaCommand
func RefreshClaudeQuotaCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandGetClaudeQuotaRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandGetClaudeQuotaRtnData](w, "refreshclaudequota", nil, opts)
	return resp, err
}

// command "refreshroutecatalog", wshserver.RefreshRouteCatalogCommand
func RefreshRouteCatalogCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "refreshroutecatalog", nil, opts)
	return err
}

// command "remotefilecopy", wshserver.RemoteFileCopyCommand
func RemoteFileCopyCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "remotefilecopy", data, opts)
	return resp, err
}

// command "remotefiledelete", wshserver.RemoteFileDeleteCommand
func RemoteFileDeleteCommand(w *wshutil.WshRpc, data wshrpc.CommandDeleteFileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotefiledelete", data, opts)
	return err
}

// command "remotefileinfo", wshserver.RemoteFileInfoCommand
func RemoteFileInfoCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefileinfo", data, opts)
	return resp, err
}

// command "remotefilejoin", wshserver.RemoteFileJoinCommand
func RemoteFileJoinCommand(w *wshutil.WshRpc, data []string, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefilejoin", data, opts)
	return resp, err
}

// command "remotefilemove", wshserver.RemoteFileMoveCommand
func RemoteFileMoveCommand(w *wshutil.WshRpc, data wshrpc.CommandFileCopyData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotefilemove", data, opts)
	return err
}

// command "remotefilestream", wshserver.RemoteFileStreamCommand
func RemoteFileStreamCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteFileStreamData, opts *wshrpc.RpcOpts) (*wshrpc.FileInfo, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.FileInfo](w, "remotefilestream", data, opts)
	return resp, err
}

// command "remotehand", wshserver.RemoteHandCommand
func RemoteHandCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteHandData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remotehand", data, opts)
	return resp, err
}

// command "remotelistentries", wshserver.RemoteListEntriesCommand
func RemoteListEntriesCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteListEntriesData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	return sendRpcRequestResponseStreamHelper[wshrpc.CommandRemoteListEntriesRtnData](w, "remotelistentries", data, opts)
}

// command "remotemkdir", wshserver.RemoteMkdirCommand
func RemoteMkdirCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotemkdir", data, opts)
	return err
}

// command "remoteoff", wshserver.RemoteOffCommand
func RemoteOffCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remoteoff", nil, opts)
	return resp, err
}

// command "remoteon", wshserver.RemoteOnCommand
func RemoteOnCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remoteon", nil, opts)
	return resp, err
}

// command "remotesetup", wshserver.RemoteSetupCommand
func RemoteSetupCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteSetupData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remotesetup", data, opts)
	return resp, err
}

// command "remotestatus", wshserver.RemoteStatusCommand
func RemoteStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remotestatus", nil, opts)
	return resp, err
}

// command "remotetakeback", wshserver.RemoteTakeBackCommand
func RemoteTakeBackCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoteHandData, opts *wshrpc.RpcOpts) (*wshrpc.RemoteStatusData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RemoteStatusData](w, "remotetakeback", data, opts)
	return resp, err
}

// command "remotewritefile", wshserver.RemoteWriteFileCommand
func RemoteWriteFileCommand(w *wshutil.WshRpc, data wshrpc.FileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "remotewritefile", data, opts)
	return err
}

// command "removebackgroundagent", wshserver.RemoveBackgroundAgentCommand
func RemoveBackgroundAgentCommand(w *wshutil.WshRpc, data wshrpc.CommandRemoveBackgroundAgentData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "removebackgroundagent", data, opts)
	return err
}

// command "reportrunphase", wshserver.ReportRunPhaseCommand
func ReportRunPhaseCommand(w *wshutil.WshRpc, data wshrpc.CommandReportRunPhaseData, opts *wshrpc.RpcOpts) (*wshrpc.CommandReportRunPhaseRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandReportRunPhaseRtnData](w, "reportrunphase", data, opts)
	return resp, err
}

// command "requestclaudesession", wshserver.RequestClaudeSessionCommand
func RequestClaudeSessionCommand(w *wshutil.WshRpc, data wshrpc.CommandRequestClaudeSessionData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "requestclaudesession", data, opts)
	return resp, err
}

// command "rescanstorage", wshserver.RescanStorageCommand
func RescanStorageCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "rescanstorage", nil, opts)
	return err
}

// command "researchcheckstart", wshserver.ResearchCheckStartCommand
func ResearchCheckStartCommand(w *wshutil.WshRpc, data wshrpc.CommandResearchCheckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "researchcheckstart", data, opts)
	return err
}

// command "researchcheckstop", wshserver.ResearchCheckStopCommand
func ResearchCheckStopCommand(w *wshutil.WshRpc, data wshrpc.CommandResearchCheckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "researchcheckstop", data, opts)
	return err
}

// command "researchignore", wshserver.ResearchIgnoreCommand
func ResearchIgnoreCommand(w *wshutil.WshRpc, data wshrpc.CommandResearchIgnoreData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "researchignore", data, opts)
	return err
}

// command "researchledger", wshserver.ResearchLedgerCommand
func ResearchLedgerCommand(w *wshutil.WshRpc, data wshrpc.CommandResearchLedgerData, opts *wshrpc.RpcOpts) (*wshrpc.ResearchLedger, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResearchLedger](w, "researchledger", data, opts)
	return resp, err
}

// command "resmonendapp", wshserver.ResMonEndAppCommand
func ResMonEndAppCommand(w *wshutil.WshRpc, data wshrpc.CommandResMonEndAppData, opts *wshrpc.RpcOpts) (*wshrpc.ResMonKillRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResMonKillRtnData](w, "resmonendapp", data, opts)
	return resp, err
}

// command "resmonkill", wshserver.ResMonKillCommand
func ResMonKillCommand(w *wshutil.WshRpc, data wshrpc.CommandResMonKillData, opts *wshrpc.RpcOpts) (*wshrpc.ResMonKillRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResMonKillRtnData](w, "resmonkill", data, opts)
	return resp, err
}

// command "resmonkillchildren", wshserver.ResMonKillChildrenCommand
func ResMonKillChildrenCommand(w *wshutil.WshRpc, data wshrpc.CommandResMonKillChildrenData, opts *wshrpc.RpcOpts) (*wshrpc.ResMonKillRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResMonKillRtnData](w, "resmonkillchildren", data, opts)
	return resp, err
}

// command "resmonkillshelltask", wshserver.ResMonKillShellTaskCommand
func ResMonKillShellTaskCommand(w *wshutil.WshRpc, data wshrpc.CommandResMonKillShellTaskData, opts *wshrpc.RpcOpts) (*wshrpc.ResMonKillRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResMonKillRtnData](w, "resmonkillshelltask", data, opts)
	return resp, err
}

// command "resmonsnapshot", wshserver.ResMonSnapshotCommand
func ResMonSnapshotCommand(w *wshutil.WshRpc, data wshrpc.CommandResMonSnapshotData, opts *wshrpc.RpcOpts) (*wshrpc.ResMonSnapshotData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ResMonSnapshotData](w, "resmonsnapshot", data, opts)
	return resp, err
}

// command "resolveambient", wshserver.ResolveAmbientCommand
func ResolveAmbientCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandResolveAmbientRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandResolveAmbientRtnData](w, "resolveambient", nil, opts)
	return resp, err
}

// command "resolvefocusscope", wshserver.ResolveFocusScopeCommand
func ResolveFocusScopeCommand(w *wshutil.WshRpc, data wshrpc.CommandResolveFocusScopeData, opts *wshrpc.RpcOpts) (*wshrpc.SpaceScope, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SpaceScope](w, "resolvefocusscope", data, opts)
	return resp, err
}

// command "resolveids", wshserver.ResolveIdsCommand
func ResolveIdsCommand(w *wshutil.WshRpc, data wshrpc.CommandResolveIdsData, opts *wshrpc.RpcOpts) (wshrpc.CommandResolveIdsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.CommandResolveIdsRtnData](w, "resolveids", data, opts)
	return resp, err
}

// command "resumerun", wshserver.ResumeRunCommand
func ResumeRunCommand(w *wshutil.WshRpc, data wshrpc.CommandPauseRunData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "resumerun", data, opts)
	return err
}

// command "reviewsidebar", wshserver.ReviewSidebarCommand
func ReviewSidebarCommand(w *wshutil.WshRpc, data wshrpc.CommandReviewSidebarData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.SidebarReviewResult] {
	return sendRpcRequestResponseStreamHelper[wshrpc.SidebarReviewResult](w, "reviewsidebar", data, opts)
}

// command "reviewsidebarkeep", wshserver.ReviewSidebarKeepCommand
func ReviewSidebarKeepCommand(w *wshutil.WshRpc, data wshrpc.CommandReviewSidebarKeepData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "reviewsidebarkeep", data, opts)
	return err
}

// command "reviewtokenestimates", wshserver.ReviewTokenEstimatesCommand
func ReviewTokenEstimatesCommand(w *wshutil.WshRpc, data wshrpc.CommandReviewTokenEstimatesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandReviewTokenEstimatesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandReviewTokenEstimatesRtnData](w, "reviewtokenestimates", data, opts)
	return resp, err
}

// command "routeannounce", wshserver.RouteAnnounceCommand
func RouteAnnounceCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "routeannounce", nil, opts)
	return err
}

// command "routeunannounce", wshserver.RouteUnannounceCommand
func RouteUnannounceCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "routeunannounce", nil, opts)
	return err
}

// command "runanswer", wshserver.RunAnswerCommand
func RunAnswerCommand(w *wshutil.WshRpc, data wshrpc.CommandRunAnswerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "runanswer", data, opts)
	return err
}

// command "runasks", wshserver.RunAsksCommand
func RunAsksCommand(w *wshutil.WshRpc, data wshrpc.CommandRunAskData, opts *wshrpc.RpcOpts) (*wshrpc.CommandDagAsksRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandDagAsksRtnData](w, "runasks", data, opts)
	return resp, err
}

// command "runqueueadd", wshserver.RunQueueAddCommand
func RunQueueAddCommand(w *wshutil.WshRpc, data wshrpc.CommandRunQueueAddData, opts *wshrpc.RpcOpts) (*wshrpc.RunQueueEntry, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RunQueueEntry](w, "runqueueadd", data, opts)
	return resp, err
}

// command "runqueuelist", wshserver.RunQueueListCommand
func RunQueueListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandRunQueueListRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandRunQueueListRtnData](w, "runqueuelist", nil, opts)
	return resp, err
}

// command "runqueueremove", wshserver.RunQueueRemoveCommand
func RunQueueRemoveCommand(w *wshutil.WshRpc, data wshrpc.CommandRunQueueIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "runqueueremove", data, opts)
	return err
}

// command "runqueuerunnext", wshserver.RunQueueRunNextCommand
func RunQueueRunNextCommand(w *wshutil.WshRpc, data wshrpc.CommandRunQueueIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "runqueuerunnext", data, opts)
	return err
}

// command "runqueuestartnow", wshserver.RunQueueStartNowCommand
func RunQueueStartNowCommand(w *wshutil.WshRpc, data wshrpc.CommandRunQueueIdData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "runqueuestartnow", data, opts)
	return err
}

// command "runstartsuggest", wshserver.RunStartSuggestCommand
func RunStartSuggestCommand(w *wshutil.WshRpc, data wshrpc.CommandRunStartSuggestData, opts *wshrpc.RpcOpts) (*wshrpc.RunStartSuggestion, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.RunStartSuggestion](w, "runstartsuggest", data, opts)
	return resp, err
}

// command "runtranscriptpath", wshserver.RunTranscriptPathCommand
func RunTranscriptPathCommand(w *wshutil.WshRpc, data wshrpc.CommandRunTranscriptPathData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "runtranscriptpath", data, opts)
	return resp, err
}

// command "runusage", wshserver.RunUsageCommand
func RunUsageCommand(w *wshutil.WshRpc, data wshrpc.CommandRunUsageData, opts *wshrpc.RpcOpts) (*wshrpc.CommandRunUsageRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandRunUsageRtnData](w, "runusage", data, opts)
	return resp, err
}

// command "scanclaudeprojects", wshserver.ScanClaudeProjectsCommand
func ScanClaudeProjectsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandScanClaudeProjectsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandScanClaudeProjectsRtnData](w, "scanclaudeprojects", nil, opts)
	return resp, err
}

// command "sealrunevidence", wshserver.SealRunEvidenceCommand
func SealRunEvidenceCommand(w *wshutil.WshRpc, data wshrpc.CommandSealRunEvidenceData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sealrunevidence", data, opts)
	return err
}

// command "searchsessions", wshserver.SearchSessionsCommand
func SearchSessionsCommand(w *wshutil.WshRpc, data wshrpc.CommandSearchSessionsData, opts *wshrpc.RpcOpts) (*wshrpc.CommandSearchSessionsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandSearchSessionsRtnData](w, "searchsessions", data, opts)
	return resp, err
}

// command "servicefavicon", wshserver.ServiceFaviconCommand
func ServiceFaviconCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceData, opts *wshrpc.RpcOpts) (*wshrpc.ServiceFaviconData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ServiceFaviconData](w, "servicefavicon", data, opts)
	return resp, err
}

// command "serviceopen", wshserver.ServiceOpenCommand
func ServiceOpenCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceData, opts *wshrpc.RpcOpts) (*wshrpc.ServiceStatus, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ServiceStatus](w, "serviceopen", data, opts)
	return resp, err
}

// command "servicerestart", wshserver.ServiceRestartCommand
func ServiceRestartCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "servicerestart", data, opts)
	return err
}

// command "serviceseen", wshserver.ServiceSeenCommand
func ServiceSeenCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceSeenData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "serviceseen", data, opts)
	return err
}

// command "servicesstatus", wshserver.ServicesStatusCommand
func ServicesStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.ServicesData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ServicesData](w, "servicesstatus", nil, opts)
	return resp, err
}

// command "servicestart", wshserver.ServiceStartCommand
func ServiceStartCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "servicestart", data, opts)
	return err
}

// command "servicestop", wshserver.ServiceStopCommand
func ServiceStopCommand(w *wshutil.WshRpc, data wshrpc.CommandServiceData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "servicestop", data, opts)
	return err
}

// command "sessionideasget", wshserver.SessionIdeasGetCommand
func SessionIdeasGetCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.SessionIdeasData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SessionIdeasData](w, "sessionideasget", nil, opts)
	return resp, err
}

// command "sessionideasmark", wshserver.SessionIdeasMarkCommand
func SessionIdeasMarkCommand(w *wshutil.WshRpc, data wshrpc.CommandSessionIdeasMarkData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sessionideasmark", data, opts)
	return err
}

// command "sessionideasresolve", wshserver.SessionIdeasResolveCommand
func SessionIdeasResolveCommand(w *wshutil.WshRpc, data wshrpc.CommandSessionIdeasResolveData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sessionideasresolve", data, opts)
	return err
}

// command "sessionideasscan", wshserver.SessionIdeasScanCommand
func SessionIdeasScanCommand(w *wshutil.WshRpc, data wshrpc.CommandSessionIdeasScanData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sessionideasscan", data, opts)
	return err
}

// command "sessionideasseed", wshserver.SessionIdeasSeedCommand
func SessionIdeasSeedCommand(w *wshutil.WshRpc, data wshrpc.CommandSessionIdeasSeedData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sessionideasseed", data, opts)
	return err
}

// command "setcanvaslink", wshserver.SetCanvasLinkCommand
func SetCanvasLinkCommand(w *wshutil.WshRpc, data wshrpc.CommandSetCanvasLinkData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setcanvaslink", data, opts)
	return err
}

// command "setchannelprofile", wshserver.SetChannelProfileCommand
func SetChannelProfileCommand(w *wshutil.WshRpc, data wshrpc.CommandSetChannelProfileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setchannelprofile", data, opts)
	return err
}

// command "setchannelread", wshserver.SetChannelReadCommand
func SetChannelReadCommand(w *wshutil.WshRpc, data wshrpc.CommandSetChannelReadData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setchannelread", data, opts)
	return err
}

// command "setchanneltier", wshserver.SetChannelTierCommand
func SetChannelTierCommand(w *wshutil.WshRpc, data wshrpc.CommandSetChannelTierData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setchanneltier", data, opts)
	return err
}

// command "setclaudelivecommands", wshserver.SetClaudeLiveCommandsCommand
func SetClaudeLiveCommandsCommand(w *wshutil.WshRpc, data wshrpc.CommandSetClaudeLiveCommandsData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setclaudelivecommands", data, opts)
	return err
}

// command "setclaudemcpserver", wshserver.SetClaudeMcpServerCommand
func SetClaudeMcpServerCommand(w *wshutil.WshRpc, data wshrpc.CommandSetClaudeMcpServerData, opts *wshrpc.RpcOpts) (bool, error) {
	resp, err := sendRpcRequestCallHelper[bool](w, "setclaudemcpserver", data, opts)
	return resp, err
}

// command "setclaudesession", wshserver.SetClaudeSessionCommand
func SetClaudeSessionCommand(w *wshutil.WshRpc, data wshrpc.CommandSetClaudeSessionData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setclaudesession", data, opts)
	return err
}

// command "setclaudeskilloverride", wshserver.SetClaudeSkillOverrideCommand
func SetClaudeSkillOverrideCommand(w *wshutil.WshRpc, data wshrpc.CommandSetClaudeSkillOverrideData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setclaudeskilloverride", data, opts)
	return err
}

// command "setconfig", wshserver.SetConfigCommand
func SetConfigCommand(w *wshutil.WshRpc, data wshrpc.MetaSettingsType, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setconfig", data, opts)
	return err
}

// command "setdossierstatus", wshserver.SetDossierStatusCommand
func SetDossierStatusCommand(w *wshutil.WshRpc, data wshrpc.CommandSetDossierStatusData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setdossierstatus", data, opts)
	return err
}

// command "setglobalprofile", wshserver.SetGlobalProfileCommand
func SetGlobalProfileCommand(w *wshutil.WshRpc, data wshrpc.CommandSetGlobalProfileData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setglobalprofile", data, opts)
	return err
}

// command "setmeta", wshserver.SetMetaCommand
func SetMetaCommand(w *wshutil.WshRpc, data wshrpc.CommandSetMetaData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setmeta", data, opts)
	return err
}

// command "setpeerinfo", wshserver.SetPeerInfoCommand
func SetPeerInfoCommand(w *wshutil.WshRpc, data string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setpeerinfo", data, opts)
	return err
}

// command "setprojectclaudeaccount", wshserver.SetProjectClaudeAccountCommand
func SetProjectClaudeAccountCommand(w *wshutil.WshRpc, data wshrpc.CommandSetProjectClaudeAccountData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setprojectclaudeaccount", data, opts)
	return err
}

// command "setprojectdisplay", wshserver.SetProjectDisplayCommand
func SetProjectDisplayCommand(w *wshutil.WshRpc, data wshrpc.CommandSetProjectDisplayData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setprojectdisplay", data, opts)
	return err
}

// command "setrtinfo", wshserver.SetRTInfoCommand
func SetRTInfoCommand(w *wshutil.WshRpc, data wshrpc.CommandSetRTInfoData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setrtinfo", data, opts)
	return err
}

// command "setrunsettings", wshserver.SetRunSettingsCommand
func SetRunSettingsCommand(w *wshutil.WshRpc, data wshrpc.CommandSetRunSettingsData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setrunsettings", data, opts)
	return err
}

// command "setsecrets", wshserver.SetSecretsCommand
func SetSecretsCommand(w *wshutil.WshRpc, data map[string]*string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "setsecrets", data, opts)
	return err
}

// command "shellcomplete", wshserver.ShellCompleteCommand
func ShellCompleteCommand(w *wshutil.WshRpc, data wshrpc.CommandShellCompleteData, opts *wshrpc.RpcOpts) ([]string, error) {
	resp, err := sendRpcRequestCallHelper[[]string](w, "shellcomplete", data, opts)
	return resp, err
}

// command "shellrun", wshserver.ShellRunCommand
func ShellRunCommand(w *wshutil.WshRpc, data wshrpc.CommandShellRunData, opts *wshrpc.RpcOpts) (*wshrpc.ShellRunResult, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.ShellRunResult](w, "shellrun", data, opts)
	return resp, err
}

// command "sidechatask", wshserver.SideChatAskCommand
func SideChatAskCommand(w *wshutil.WshRpc, data wshrpc.CommandSideChatAskData, opts *wshrpc.RpcOpts) (*wshrpc.SideChatThread, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.SideChatThread](w, "sidechatask", data, opts)
	return resp, err
}

// command "sidechatend", wshserver.SideChatEndCommand
func SideChatEndCommand(w *wshutil.WshRpc, data wshrpc.CommandSideChatEndData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sidechatend", data, opts)
	return err
}

// command "sidechatlist", wshserver.SideChatListCommand
func SideChatListCommand(w *wshutil.WshRpc, data wshrpc.CommandSideChatListData, opts *wshrpc.RpcOpts) ([]wshrpc.SideChatThread, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.SideChatThread](w, "sidechatlist", data, opts)
	return resp, err
}

// command "sizebuildoutput", wshserver.SizeBuildOutputCommand
func SizeBuildOutputCommand(w *wshutil.WshRpc, data wshrpc.CommandSizeBuildOutputData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "sizebuildoutput", data, opts)
	return err
}

// command "stopdevserver", wshserver.StopDevServerCommand
func StopDevServerCommand(w *wshutil.WshRpc, data wshrpc.CommandStopDevServerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "stopdevserver", data, opts)
	return err
}

// command "stopprocess", wshserver.StopProcessCommand
func StopProcessCommand(w *wshutil.WshRpc, data wshrpc.CommandStopProcessData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "stopprocess", data, opts)
	return err
}

// command "stoprunworker", wshserver.StopRunWorkerCommand
func StopRunWorkerCommand(w *wshutil.WshRpc, data wshrpc.CommandStopRunWorkerData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "stoprunworker", data, opts)
	return err
}

// command "stopsizingbuildoutput", wshserver.StopSizingBuildOutputCommand
func StopSizingBuildOutputCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "stopsizingbuildoutput", nil, opts)
	return err
}

// command "streamagentlivereply", wshserver.StreamAgentLiveReplyCommand
func StreamAgentLiveReplyCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamAgentLiveReplyData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.AgentLiveReplyUpdate] {
	return sendRpcRequestResponseStreamHelper[wshrpc.AgentLiveReplyUpdate](w, "streamagentlivereply", data, opts)
}

// command "streamagenttranscript", wshserver.StreamAgentTranscriptCommand
func StreamAgentTranscriptCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamAgentTranscriptData, opts *wshrpc.RpcOpts) chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate] {
	return sendRpcRequestResponseStreamHelper[wshrpc.AgentTranscriptUpdate](w, "streamagenttranscript", data, opts)
}

// command "streamdata", wshserver.StreamDataCommand
func StreamDataCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "streamdata", data, opts)
	return err
}

// command "streamdataack", wshserver.StreamDataAckCommand
func StreamDataAckCommand(w *wshutil.WshRpc, data wshrpc.CommandStreamAckData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "streamdataack", data, opts)
	return err
}

// command "studycount", wshserver.StudyCountCommand
func StudyCountCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyCountData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "studycount", data, opts)
	return err
}

// command "studyhookbegin", wshserver.StudyHookBeginCommand
func StudyHookBeginCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyHookBeginData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyHookBeginRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyHookBeginRtnData](w, "studyhookbegin", data, opts)
	return resp, err
}

// command "studyhookend", wshserver.StudyHookEndCommand
func StudyHookEndCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyHookEndData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "studyhookend", data, opts)
	return err
}

// command "studynoteask", wshserver.StudyNoteAskCommand
func StudyNoteAskCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyNoteAskData, opts *wshrpc.RpcOpts) (*wshrpc.StudyNote, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyNote](w, "studynoteask", data, opts)
	return resp, err
}

// command "studynotes", wshserver.StudyNotesCommand
func StudyNotesCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyNotesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyNotesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyNotesRtnData](w, "studynotes", data, opts)
	return resp, err
}

// command "studyoverview", wshserver.StudyOverviewCommand
func StudyOverviewCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyOverviewData, opts *wshrpc.RpcOpts) (*wshrpc.StudyOverview, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyOverview](w, "studyoverview", data, opts)
	return resp, err
}

// command "studyprompt", wshserver.StudyPromptCommand
func StudyPromptCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyPromptData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyPromptRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyPromptRtnData](w, "studyprompt", data, opts)
	return resp, err
}

// command "studyread", wshserver.StudyReadCommand
func StudyReadCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.StudyRead, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyRead](w, "studyread", nil, opts)
	return resp, err
}

// command "studyreadcheck", wshserver.StudyReadCheckCommand
func StudyReadCheckCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyReadCheckData, opts *wshrpc.RpcOpts) (*wshrpc.StudyRead, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyRead](w, "studyreadcheck", data, opts)
	return resp, err
}

// command "studyreportretry", wshserver.StudyReportRetryCommand
func StudyReportRetryCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "studyreportretry", nil, opts)
	return err
}

// command "studyreview", wshserver.StudyReviewCommand
func StudyReviewCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyReviewData, opts *wshrpc.RpcOpts) (*wshrpc.StudyWordEntry, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyWordEntry](w, "studyreview", data, opts)
	return resp, err
}

// command "studyset", wshserver.StudySetCommand
func StudySetCommand(w *wshutil.WshRpc, data wshrpc.CommandStudySetData, opts *wshrpc.RpcOpts) (*wshrpc.StudyState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyState](w, "studyset", data, opts)
	return resp, err
}

// command "studystate", wshserver.StudyStateCommand
func StudyStateCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.StudyState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyState](w, "studystate", nil, opts)
	return resp, err
}

// command "studytest", wshserver.StudyTestCommand
func StudyTestCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.StudyTest, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyTest](w, "studytest", nil, opts)
	return resp, err
}

// command "studytestsave", wshserver.StudyTestSaveCommand
func StudyTestSaveCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyTestSaveData, opts *wshrpc.RpcOpts) (*wshrpc.StudyTest, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyTest](w, "studytestsave", data, opts)
	return resp, err
}

// command "studyteststart", wshserver.StudyTestStartCommand
func StudyTestStartCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.StudyTest, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyTest](w, "studyteststart", nil, opts)
	return resp, err
}

// command "studytestsubmit", wshserver.StudyTestSubmitCommand
func StudyTestSubmitCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyTestSaveData, opts *wshrpc.RpcOpts) (*wshrpc.StudyTest, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyTest](w, "studytestsubmit", data, opts)
	return resp, err
}

// command "studytoday", wshserver.StudyTodayCommand
func StudyTodayCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.StudyToday, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyToday](w, "studytoday", nil, opts)
	return resp, err
}

// command "studytodaycheck", wshserver.StudyTodayCheckCommand
func StudyTodayCheckCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyTodayCheckData, opts *wshrpc.RpcOpts) (*wshrpc.StudyToday, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.StudyToday](w, "studytodaycheck", data, opts)
	return resp, err
}

// command "studyuseit", wshserver.StudyUseItCommand
func StudyUseItCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyUseItData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyUseItRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyUseItRtnData](w, "studyuseit", data, opts)
	return resp, err
}

// command "studywordadd", wshserver.StudyWordAddCommand
func StudyWordAddCommand(w *wshutil.WshRpc, data wshrpc.CommandStudyWordAddData, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyWordAddRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyWordAddRtnData](w, "studywordadd", data, opts)
	return resp, err
}

// command "studywords", wshserver.StudyWordsCommand
func StudyWordsCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandStudyWordsRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandStudyWordsRtnData](w, "studywords", nil, opts)
	return resp, err
}

// command "telegrampair", wshserver.TelegramPairCommand
func TelegramPairCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wshrpc.TelegramPairData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.TelegramPairData](w, "telegrampair", nil, opts)
	return resp, err
}

// command "telegramstatus", wshserver.TelegramStatusCommand
func TelegramStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (wshrpc.TelegramStatusData, error) {
	resp, err := sendRpcRequestCallHelper[wshrpc.TelegramStatusData](w, "telegramstatus", nil, opts)
	return resp, err
}

// command "telegramunpair", wshserver.TelegramUnpairCommand
func TelegramUnpairCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "telegramunpair", nil, opts)
	return err
}

// command "termgetscrollbacklines", wshserver.TermGetScrollbackLinesCommand
func TermGetScrollbackLinesCommand(w *wshutil.WshRpc, data wshrpc.CommandTermGetScrollbackLinesData, opts *wshrpc.RpcOpts) (*wshrpc.CommandTermGetScrollbackLinesRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandTermGetScrollbackLinesRtnData](w, "termgetscrollbacklines", data, opts)
	return resp, err
}

// command "toolssetuser", wshserver.ToolsSetUserCommand
func ToolsSetUserCommand(w *wshutil.WshRpc, data wshrpc.CommandToolsSetUserData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "toolssetuser", data, opts)
	return err
}

// command "toolsstatus", wshserver.ToolsStatusCommand
func ToolsStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.CommandToolsStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandToolsStatusRtnData](w, "toolsstatus", nil, opts)
	return resp, err
}

// command "translate", wshserver.TranslateCommand
func TranslateCommand(w *wshutil.WshRpc, data wshrpc.CommandTranslateData, opts *wshrpc.RpcOpts) (*wshrpc.CommandTranslateRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandTranslateRtnData](w, "translate", data, opts)
	return resp, err
}

// command "uiagentcloseself", wshserver.UiAgentCloseSelfCommand
func UiAgentCloseSelfCommand(w *wshutil.WshRpc, data wshrpc.CommandUiAgentCloseSelfData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "uiagentcloseself", data, opts)
	return resp, err
}

// command "uiboardview", wshserver.UiBoardViewCommand
func UiBoardViewCommand(w *wshutil.WshRpc, data wshrpc.CommandUiBoardViewData, opts *wshrpc.RpcOpts) (*wshrpc.UiBoardView, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UiBoardView](w, "uiboardview", data, opts)
	return resp, err
}

// command "uibrainstormclose", wshserver.UiBrainstormCloseCommand
func UiBrainstormCloseCommand(w *wshutil.WshRpc, data wshrpc.CommandUiBrainstormCloseData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "uibrainstormclose", data, opts)
	return resp, err
}

// command "uiinvoke", wshserver.UiInvokeCommand
func UiInvokeCommand(w *wshutil.WshRpc, data wshrpc.CommandUiInvokeData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "uiinvoke", data, opts)
	return resp, err
}

// command "uireveal", wshserver.UiRevealCommand
func UiRevealCommand(w *wshutil.WshRpc, data wshrpc.CommandUiRevealData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "uireveal", data, opts)
	return resp, err
}

// command "uistate", wshserver.UiStateCommand
func UiStateCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.UiState, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.UiState](w, "uistate", nil, opts)
	return resp, err
}

// command "undomemorybatch", wshserver.UndoMemoryBatchCommand
func UndoMemoryBatchCommand(w *wshutil.WshRpc, data wshrpc.CommandUndoMemoryBatchData, opts *wshrpc.RpcOpts) (*wshrpc.MemHygieneProject, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.MemHygieneProject](w, "undomemorybatch", data, opts)
	return resp, err
}

// command "updateharness", wshserver.UpdateHarnessCommand
func UpdateHarnessCommand(w *wshutil.WshRpc, data wshrpc.CommandUpdateHarnessData, opts *wshrpc.RpcOpts) (*wshrpc.CommandUpdateHarnessRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandUpdateHarnessRtnData](w, "updateharness", data, opts)
	return resp, err
}

// command "updateworkspacetabids", wshserver.UpdateWorkspaceTabIdsCommand
func UpdateWorkspaceTabIdsCommand(w *wshutil.WshRpc, arg1 string, arg2 []string, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "updateworkspacetabids", wshrpc.MultiArg{Args: []any{arg1, arg2}}, opts)
	return err
}

// command "vaultsetremote", wshserver.VaultSetRemoteCommand
func VaultSetRemoteCommand(w *wshutil.WshRpc, data wshrpc.CommandVaultSetRemoteData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "vaultsetremote", data, opts)
	return err
}

// command "vaultstatus", wshserver.VaultStatusCommand
func VaultStatusCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.VaultStatusRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.VaultStatusRtnData](w, "vaultstatus", nil, opts)
	return resp, err
}

// command "vaultsync", wshserver.VaultSyncCommand
func VaultSyncCommand(w *wshutil.WshRpc, data wshrpc.CommandVaultSyncData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "vaultsync", data, opts)
	return err
}

// command "verifygate", wshserver.VerifyGateCommand
func VerifyGateCommand(w *wshutil.WshRpc, data wshrpc.CommandVerifyGateData, opts *wshrpc.RpcOpts) (*wshrpc.VerifyGateData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.VerifyGateData](w, "verifygate", data, opts)
	return resp, err
}

// command "verifyreport", wshserver.VerifyReportCommand
func VerifyReportCommand(w *wshutil.WshRpc, data wshrpc.CommandVerifyReportData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "verifyreport", data, opts)
	return err
}

// command "verifyskip", wshserver.VerifySkipCommand
func VerifySkipCommand(w *wshutil.WshRpc, data wshrpc.CommandVerifySkipData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "verifyskip", data, opts)
	return err
}

// command "waveinfo", wshserver.WaveInfoCommand
func WaveInfoCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.WaveInfoData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.WaveInfoData](w, "waveinfo", nil, opts)
	return resp, err
}

// command "workflowscan", wshserver.WorkflowScanCommand
func WorkflowScanCommand(w *wshutil.WshRpc, data wshrpc.CommandWorkflowScanData, opts *wshrpc.RpcOpts) (*waveobj.WorkflowScan, error) {
	resp, err := sendRpcRequestCallHelper[*waveobj.WorkflowScan](w, "workflowscan", data, opts)
	return resp, err
}

// command "workflowscanresult", wshserver.WorkflowScanResultCommand
func WorkflowScanResultCommand(w *wshutil.WshRpc, data wshrpc.CommandWorkflowScanResultData, opts *wshrpc.RpcOpts) error {
	_, err := sendRpcRequestCallHelper[any](w, "workflowscanresult", data, opts)
	return err
}

// command "workflowscanstart", wshserver.WorkflowScanStartCommand
func WorkflowScanStartCommand(w *wshutil.WshRpc, data wshrpc.CommandWorkflowScanStartData, opts *wshrpc.RpcOpts) (*wshrpc.CommandWorkflowScanStartRtnData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.CommandWorkflowScanStartRtnData](w, "workflowscanstart", data, opts)
	return resp, err
}

// command "workspacelist", wshserver.WorkspaceListCommand
func WorkspaceListCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) ([]wshrpc.WorkspaceInfoData, error) {
	resp, err := sendRpcRequestCallHelper[[]wshrpc.WorkspaceInfoData](w, "workspacelist", nil, opts)
	return resp, err
}

// command "writetempfile", wshserver.WriteTempFileCommand
func WriteTempFileCommand(w *wshutil.WshRpc, data wshrpc.CommandWriteTempFileData, opts *wshrpc.RpcOpts) (string, error) {
	resp, err := sendRpcRequestCallHelper[string](w, "writetempfile", data, opts)
	return resp, err
}

// command "xmastree", wshserver.XmasTreeCommand
func XmasTreeCommand(w *wshutil.WshRpc, opts *wshrpc.RpcOpts) (*wshrpc.XmasTreeData, error) {
	resp, err := sendRpcRequestCallHelper[*wshrpc.XmasTreeData](w, "xmastree", nil, opts)
	return resp, err
}
