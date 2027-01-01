// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// MachineCommands back the menu bar / tray popover (spec 2026-10-15-tray-popover-design.md).
type MachineCommands interface {
	GetMachineStatsCommand(ctx context.Context) (*MachineStatsData, error) // memory, its pressure, swap, the last 5 seconds' CPU and the disks
	AgentCpuCommand(ctx context.Context) (*AgentCpuData, error)            // each agent's CPU, sampled only while asked (Sidecar's strain band)
}

// AgentCpuData is one reading of each agent's CPU: the strain band in the Sidecar window names the heaviest agents by
// it (spec 2026-11-13-sidecar-design.md, section 4).
type AgentCpuData struct {
	Supported bool            `json:"supported"` // false where no sampler exists (Linux)
	Ready     bool            `json:"ready"`     // false until a second sample gives deltas
	Agents    []AgentCpuAgent `json:"agents"`
}

type AgentCpuAgent struct {
	BlockId string           `json:"blockid"`
	Cpu     float64          `json:"cpu"`           // percent of the whole machine, 0-100, as resmon's groups
	Top     *AgentCpuProcess `json:"top,omitempty"` // its busiest descendant; absent when it runs nothing but itself
}

type AgentCpuProcess struct {
	Pid     int32   `json:"pid"`
	Command string  `json:"command"` // memusage.ShortCommand of its command line
	Cpu     float64 `json:"cpu"`
}

type MachineStatsData struct {
	MemTotal     uint64            `json:"memtotal"`
	MemAvailable uint64            `json:"memavailable"`
	Pressure     string            `json:"pressure"`         // "normal", "high", "critical", or "" with no reading
	CpuPct       *float64          `json:"cpupct,omitempty"` // the busy percent over the last 5-second reading; none before wavesrv's first
	SwapTotal    uint64            `json:"swaptotal"`        // not in MemTotal; 0 with no swap file
	SwapUsed     uint64            `json:"swapused"`
	Disks        []MachineDiskData `json:"disks"` // the system disk first; on Windows each lettered volume on a disk partition
}

type MachineDiskData struct {
	Name  string `json:"name"`
	Root  string `json:"root"` // where its paths start: `C:\` or "/"
	Total uint64 `json:"total"`
	Free  uint64 `json:"free"`
}

// MachineCpuData is the machinecpu event: the machine's busy percent over the last 5 seconds, sent when the whole
// percent changes. The app bar's figure and a Mac's menu bar take it, so the two change together.
type MachineCpuData struct {
	Pct int `json:"pct"`
}

// MemoryPressureData is the memorypressure event: the level's word and the memory available, each time either
// changes (the memory by a tenth of a GiB).
type MemoryPressureData struct {
	Level        string `json:"level"`
	MemAvailable uint64 `json:"memavailable"` // 0 with no reading
}
