// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A read a view makes once at mount, of a list wavesrv then keeps current with events (the run queue). Read once and
// dropped on failure, it never came back: after a reinstall the backend was not up yet when the Agent tree mounted, and
// the tree showed no queued runs until a reload. So a failed read is tried again after each backoff step, and every
// time the socket comes back the list is read again, since an event pushed while it was down never arrives.
// Pure: no store or RPC import; the caller hands in the read, where it lands and the reconnect hook.

// how long a failed read waits before each next try; once they run out, the next reconnect reads again
export const BOOT_READ_RETRY_MS: readonly number[] = [1000, 2000, 5000, 10000, 30000];

export interface BootReadOptions<T> {
    read: () => Promise<T>;
    land: (value: T) => void;
    // every failed try, with its index (0 the first); the read stays as it was
    fail?: (err: unknown, attempt: number) => void;
    // subscribes a handler run each time the socket comes back; returns the unsubscribe
    onReconnect: (handler: () => void) => () => void;
    retryMs?: readonly number[];
}

export interface BootRead {
    // read now, dropping any read still out and any pending retry (an event that asks for a fresh read)
    read(): void;
    // an event delivered the value itself: a read still out would put back an older one, so it is dropped
    heard(): void;
    stop(): void;
}

/** Starts the read at once. Only the newest read may land, and none after `heard` or `stop`. */
export function startBootRead<T>(opts: BootReadOptions<T>): BootRead {
    const retryMs = opts.retryMs ?? BOOT_READ_RETRY_MS;
    let gen = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cancelRetry = () => {
        if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
        }
    };

    const attempt = (n: number) => {
        cancelRetry();
        const mine = ++gen;
        let p: Promise<T>;
        try {
            p = opts.read();
        } catch (e) {
            p = Promise.reject(e);
        }
        p.then(
            (value) => {
                if (!stopped && mine === gen) {
                    opts.land(value);
                }
            },
            (err) => {
                if (stopped || mine !== gen) {
                    return;
                }
                opts.fail?.(err, n);
                const delay = retryMs[n];
                if (delay == null) {
                    return;
                }
                timer = setTimeout(() => {
                    timer = undefined;
                    if (!stopped && mine === gen) {
                        attempt(n + 1);
                    }
                }, delay);
            }
        );
    };

    const offReconnect = opts.onReconnect(() => {
        if (!stopped) {
            attempt(0);
        }
    });
    attempt(0);

    return {
        read: () => {
            if (!stopped) {
                attempt(0);
            }
        },
        heard: () => {
            gen++;
            cancelRetry();
        },
        stop: () => {
            stopped = true;
            gen++;
            cancelRetry();
            offReconnect();
        },
    };
}
