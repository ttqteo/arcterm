// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import clsx from "clsx";
import React from "react";

export class NullErrorBoundary extends React.Component<
    { children: React.ReactNode; debugName?: string },
    { hasError: boolean }
> {
    constructor(props: { children: React.ReactNode; debugName?: string }) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error(`${this.props.debugName ?? "NullErrorBoundary"} error boundary caught error`, error, info);
    }

    render() {
        if (this.state.hasError) {
            return null;
        }
        return this.props.children;
    }
}

type PanelErrorBoundaryProps = {
    // what the person calls the part that broke: "File", "Chat", "Doc review"
    name: string;
    // a new value draws the children again: another file, another agent, another conversation
    resetKey?: string | number | null;
    // "window": the whole page broke, so the fallback fills it and offers a reload too
    fill?: "panel" | "window";
    children: React.ReactNode;
};

/** A view that throws while it renders shows this in its place, instead of taking the whole page down with it: the rest
 * of the cockpit keeps working. Try again draws it once more; a new `resetKey` does too. The root's createRoot options
 * (rendererror.ts) write the error and the components it was thrown in to waveapp.log. */
export class PanelErrorBoundary extends React.Component<PanelErrorBoundaryProps, { error: Error | null }> {
    state: { error: Error | null } = { error: null };

    static getDerivedStateFromError(error: unknown) {
        return { error: error instanceof Error ? error : new Error(String(error)) };
    }

    componentDidUpdate(prev: PanelErrorBoundaryProps) {
        if (this.state.error != null && prev.resetKey !== this.props.resetKey) {
            this.setState({ error: null });
        }
    }

    render() {
        const { error } = this.state;
        if (error == null) {
            return this.props.children;
        }
        const window_ = this.props.fill === "window";
        return (
            <div
                role="alert"
                data-render-error={this.props.name}
                className={clsx(
                    "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center",
                    window_ && "h-full w-full bg-surface"
                )}
            >
                <div className="text-[13px] font-semibold text-ink-hi">
                    {this.props.name} hit an error and stopped drawing
                </div>
                <div className="max-w-[480px] break-words font-mono text-[12px] leading-[1.5] text-ink-mid">
                    {error.message}
                </div>
                <div className="mt-1 flex gap-2">
                    <button
                        type="button"
                        onClick={() => this.setState({ error: null })}
                        className="rounded border border-border px-3 py-1 text-[12px] text-ink-hi hover:bg-surface-hover"
                    >
                        Try again
                    </button>
                    {window_ ? (
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="rounded border border-border px-3 py-1 text-[12px] text-ink-hi hover:bg-surface-hover"
                        >
                            Reload window
                        </button>
                    ) : null}
                </div>
            </div>
        );
    }
}
