import { DshEventIndex } from './dsh-identity.ts';
import { type DashboardPreset, type DashboardData } from './dsh-dashboard.ts';
import type { DshSettingsConfig } from './dsh-settings.ts';
import { PenroLoop, type HostOptions, type Message, type Node } from '../src/spi.ts';
type Host = Record<string, any>;
export type DshOptions = HostOptions & {
    dshHome?: string;
    storageRoot?: string;
    reserveTokens?: number;
    /** Set false to disable Penro ingress offloading (e.g. when relying solely on dsh-spill-policy). */
    offload?: boolean;
    dashboardSettings?: DshSettingsConfig;
    keepHostRunning?: boolean;
    /** Prompt section order for ctx.systemPrompt.section(); defaults to 200. */
    promptOrder?: number;
    onCore?: (core: PenroLoop, sessionId: string) => void;
};
interface PendingEdit {
    startSeq: number;
    endSeq: number;
    replacement: string | null;
    insertAfter?: boolean;
    summaryNode?: Node;
}
interface PendingSurfaceCommit {
    callId: string;
    commit: string;
    edits: PendingEdit[];
    receipt: string;
}
interface SessionState {
    core: PenroLoop;
    confirmRead: (path: string) => void;
    directory: string;
    panel: boolean;
    model?: string;
    override?: DashboardPreset;
    usableWindow: number;
    records: Required<NonNullable<DashboardData['records']>>;
    usage: {
        uncachedInput: number;
        cachedInput: number;
        cacheWrite: number;
        output: number;
        avoided: number;
        estimatedUsd?: number;
        savedUsd?: number;
    };
    pending: boolean;
    busy: boolean;
    problem?: string;
    waitForUsage?: boolean;
    priorSavings: {
        offload: number;
        compaction: number;
        offloads: number;
        local: number;
    };
    noticeAt?: number;
    lastUrgent?: boolean;
    observe: (event: Host, replay?: boolean) => void;
    frozen: boolean;
    newTurn: boolean;
    index: DshEventIndex;
    legacyCheck: boolean;
    identityIssue?: string;
    outbox?: Outbox;
    observedEvents: Set<number>;
    mayHaveNotices?: boolean;
    hydrated: boolean;
    hydrating?: Promise<void>;
}
type SurfaceOp = {
    message: Host;
    intent: Host;
};
type Outbox = {
    phase: 'preparing';
    callId: string;
    prior?: string;
} | {
    phase: 'queued';
    pending: PendingSurfaceCommit;
} | {
    phase: 'sending';
    callId: string;
    operations: SurfaceOp[];
};
/** Translate one DSH surface message into the canonical Penro Loop SPI Message. */
export declare function publicMessage(message: Host, core?: PenroLoop, id?: string): Message;
/**
 * Report DSH TokenUsage to PenroLoop.
 * In DSH v0.3, `inputTokens`, `cacheReadTokens`, and `cacheWriteTokens` are disjoint;
 * PenroLoop expects total `input` including cached tokens.
 */
export declare function observeUsage(core: PenroLoop, usage: Host | undefined): boolean;
/** Flush queued DSH surfaceOp replacements safely at agent/pre-step (after tool/result settles). */
export declare function flushPendingSurfaceCommit(session: Host, state: SessionState, _position?: {
    turn: number;
    step: number;
}): boolean;
/** Create a DeepSeek Harness (v0.3+) Cordis plugin for Penro Loop. */
export declare function createDshPlugin(defaults?: DshOptions): {
    name: string;
    inject: readonly ["tools", "systemPrompt"];
    apply: (ctx: Host, runtimeConfig?: DshOptions) => void;
};
export declare const name = "penro-loop";
export declare const inject: readonly ["tools", "systemPrompt"];
declare const defaultPlugin: {
    name: string;
    inject: readonly ["tools", "systemPrompt"];
    apply: (ctx: Host, runtimeConfig?: DshOptions) => void;
};
export declare const apply: (ctx: Host, runtimeConfig?: DshOptions) => void;
export default defaultPlugin;
