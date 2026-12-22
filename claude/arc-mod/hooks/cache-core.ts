// session transcript -> the notice for the prompt-cache misses of the turn that just ended.
// a request whose prompt overlaps the previous request's but reads less of it from cache re-billed the
// gap. kept free of the engine so vitest can run it; register.ts does the read and the call.

export type TranscriptEntry = {
    type?: string;
    subtype?: string;
    timestamp?: string;
    isMeta?: boolean;
    isCompactSummary?: boolean;
    isSidechain?: boolean;
    message?: {
        id?: string;
        model?: string;
        content?: string | readonly { type?: string }[];
        usage?: {
            input_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
            cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
        };
    };
};

// "unknown" when neither a model switch nor an expired cache explains the miss
export type CacheMissCause = "idle" | "model" | "unknown";

export type CacheMiss = {
    missedTokens: number;
    cause: CacheMissCause;
    idleMs: number;
    // the cache life the session was using
    cacheLife: "5m" | "1h";
    // the model of the request that missed
    model: string;
};

type Request = { id?: string; model?: string; tokens: number; endMs: number; hasReportedCache: boolean };

// at or below this is cache-breakpoint granularity, not a miss
const NOISE_FLOOR_TOKENS = 1024;
const NOTICE_MIN_TOKENS = 20_000;
const MINUTE_MS = 60_000;
const TTL_5M_MS = 5 * MINUTE_MS;
const TTL_1H_MS = 60 * MINUTE_MS;
const SYNTHETIC_MODEL = "<synthetic>";

// the trailing line may still be mid-write, so a line that does not parse is dropped
export function transcriptEntries(text: string): TranscriptEntry[] {
    const entries: TranscriptEntry[] = [];
    for (const line of text.split("\n")) {
        if (!line.trim()) {
            continue;
        }
        try {
            entries.push(JSON.parse(line));
        } catch {
            continue;
        }
    }
    return entries;
}

// a real prompt starts a turn; tool results, skill and meta injections and compact summaries don't
function isPrompt(e: TranscriptEntry): boolean {
    if (e.type !== "user" || e.isMeta || e.isCompactSummary || e.isSidechain) {
        return false;
    }
    const content = e.message?.content;
    return typeof content === "string" || (Array.isArray(content) && !content.some((b) => b.type === "tool_result"));
}

// misses paid by main-thread requests since the last prompt. requests are compared across turn
// boundaries so the first request after an idle gap is caught
function turnMisses(entries: readonly TranscriptEntry[]): CacheMiss[] {
    let prev: Request | undefined;
    let ttlMs = TTL_5M_MS;
    let misses: CacheMiss[] = [];
    for (const e of entries) {
        if (e.type === "system" && e.subtype === "compact_boundary") {
            // the next prompt is new content, not re-billed content
            prev = undefined;
            continue;
        }
        if (isPrompt(e)) {
            misses = [];
            continue;
        }
        const msg = e.message;
        const u = msg?.usage;
        if (e.type !== "assistant" || e.isSidechain || !u || msg.model === SYNTHETIC_MODEL) {
            continue;
        }
        const ts = Date.parse(e.timestamp ?? "");
        // one response is written as one line per content block, each carrying the same usage
        if (prev && prev.id === msg.id) {
            prev.endMs = ts;
            continue;
        }
        const read = u.cache_read_input_tokens ?? 0;
        const written = u.cache_creation_input_tokens ?? 0;
        const tokens = (u.input_tokens ?? 0) + read + written;
        if (tokens <= 0) {
            continue;
        }
        const hasReportedCache = read + written > 0;
        // a zero-cache request only counts once caching was seen, else caching is simply off
        if (prev && (hasReportedCache || prev.hasReportedCache)) {
            const missedTokens = Math.min(prev.tokens, tokens) - read;
            if (missedTokens > NOISE_FLOOR_TOKENS) {
                const idleMs = ts - prev.endMs;
                misses.push({
                    missedTokens,
                    cause: msg.model !== prev.model ? "model" : idleMs >= ttlMs ? "idle" : "unknown",
                    idleMs,
                    cacheLife: ttlMs === TTL_1H_MS ? "1h" : "5m",
                    model: msg.model ?? "",
                });
            }
        }
        if ((u.cache_creation?.ephemeral_1h_input_tokens ?? 0) > 0) {
            ttlMs = TTL_1H_MS;
        } else if ((u.cache_creation?.ephemeral_5m_input_tokens ?? 0) > 0) {
            ttlMs = TTL_5M_MS;
        }
        prev = {
            id: msg.id,
            model: msg.model,
            tokens,
            endMs: ts,
            hasReportedCache: hasReportedCache || Boolean(prev?.hasReportedCache),
        };
    }
    return misses;
}

function formatTokens(n: number): string {
    return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`;
}

function formatIdle(ms: number): string {
    const minutes = Math.round(ms / MINUTE_MS);
    if (minutes < 60) {
        return `${minutes} min`;
    }
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ""}`;
}

function lead(misses: readonly CacheMiss[]): string {
    if (misses.length > 1) {
        return `${misses.length} cache misses this turn.`;
    }
    const [miss] = misses;
    switch (miss?.cause) {
        case "model":
            return "Cache started over after a model switch.";
        case "idle":
            return `Cache expired after ${formatIdle(miss.idleMs)} idle.`;
        default:
            return "Cache missed.";
    }
}

// a turn's misses in one line, the same words wherever they show. `price` is the cost, for Chat, which has the prices
export function cacheMissLine(misses: readonly CacheMiss[], price?: string): string {
    const total = formatTokens(misses.reduce((sum, m) => sum + m.missedTokens, 0));
    const cost = price != null ? `, about ${price} at API prices` : "";
    return `${lead(misses)} ${total} tokens billed again${cost}.`;
}

// the last turn's misses worth telling; null when there are none
function noticeableMisses(entries: readonly TranscriptEntry[]): CacheMiss[] | null {
    const misses = turnMisses(entries).filter((m) => m.missedTokens >= NOTICE_MIN_TOKENS);
    return misses.length > 0 ? misses : null;
}

// one notice a turn; null when the turn was billed again for nothing worth saying
export function cacheMissNotice(entries: readonly TranscriptEntry[]): string | null {
    const misses = noticeableMisses(entries);
    return misses ? cacheMissLine(misses) : null;
}

// the misses from raw transcript lines, for arcterm's Chat, which prices each one (chatcachemisswords.ts). a tool's
// result is neither a prompt nor a request and can be large, so its line is not parsed; a prompt that quotes one has its
// quotes escaped and still is
export function cacheMissFromLines(lines: readonly string[]): CacheMiss[] | null {
    const read = lines.filter(
        (line) =>
            line.includes('"type":"assistant"') ||
            line.includes('"compact_boundary"') ||
            (line.includes('"type":"user"') && !line.includes('"type":"tool_result"'))
    );
    return noticeableMisses(transcriptEntries(read.join("\n")));
}
