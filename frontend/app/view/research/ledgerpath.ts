// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where a project's experiment ledger is, and how a view asks its host to open a file. A file window loads this, so it
// imports nothing of the cockpit (as every module of this folder).

export const LEDGER_REL = ".arc/research.yaml";

/** opens a file in the host's viewer; with a line, in Source at that line */
export type OpenLedgerFile = (abs: string, line?: number) => void;

/** whether a path, relative or absolute, with either separator, is a ledger: research.yaml under a folder named .arc */
export function isLedgerPath(path: string): boolean {
    const parts = path.split(/[\\/]/);
    return parts.length >= 2 && parts.slice(-2).join("/") === LEDGER_REL;
}

/** the folder holding .arc, from a ledger's absolute path */
export function ledgerRoot(abs: string): string {
    const root = abs.slice(0, -LEDGER_REL.length - 1);
    // at a filesystem or drive root the separator is the folder's own name
    return root === "" || root.endsWith(":") ? abs.slice(0, root.length + 1) : root;
}

/** a root's ledger file */
export function ledgerAbs(root: string): string {
    return `${root.replace(/[\\/]+$/, "")}/${LEDGER_REL}`;
}
