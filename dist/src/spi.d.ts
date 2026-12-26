/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import { type PolicyOptions, type PresetInput } from './presets.ts';
export { lightModel, resolvePreset, type Preset, type PresetInput, type RentCost } from './presets.ts';
import { syncWithoutView } from './runtime.ts';
import type { ContentBlock, Message, MessageContent, Node } from './messages.ts';
import type { HistoryPoint } from './history.ts';
import { type Replacement } from './archive.ts';
import { type TokenEstimator } from './measure.ts';
import { type ModelCost, type PriceRates } from './policy-types.ts';
import { type ToolOutput } from './offload.ts';
export type { ContentBlock, Message, MessageContent, Node, Replacement, ToolOutput, HistoryPoint, TokenEstimator };
export interface HostOptions extends PolicyOptions {
    fidelityContract?: boolean;
    /** Usable input after reserving the host's output budget. */
    usableWindow?: number;
    model?: string;
    cost?: ModelCost;
    priceRates?: PriceRates;
    pricingCliffTokens?: number;
    cacheWriteMultiplier?: number;
    tokenEstimator?: TokenEstimator;
    workspaceLink?: boolean;
}
export interface ContextOptions extends HostOptions {
    /** One persistent directory and one writer per session. */
    session: string;
    directory: string;
    workspace: string;
}
/** input includes cached tokens. cost is the provider's total USD for this request. */
export interface Usage {
    input: number;
    output: number;
    cached?: number;
    cost?: number;
}
export declare function sessionDirectory(agentDir: string, session: string, storageRoot?: string): string;
export declare class PenroLoop {
    #private;
    private readonly runtime;
    private readonly options;
    private readonly engine;
    readonly archive: string;
    private billed;
    private requests;
    private peakInput;
    private cacheObservedRequests;
    private cachedInputTotal;
    private cachedHitTotal;
    private lastCached;
    private compactionSavedTokens;
    constructor(options: ContextOptions);
    get preset(): "latest" | "paper-v1" | "experimental";
    setPreset(preset: PresetInput): void;
    get fidelityContract(): string | undefined;
    /** Refresh host pricing and capacity without resetting the session's observations. */
    updateModel(change: Pick<HostOptions, 'model' | 'cost' | 'usableWindow'>): void;
    private measured;
    /** Supply the entire ordered host projection with stable IDs, excluding transient notices. */
    sync(messages: Message[]): Node[];
    /** Internal DSH hook: preserve validation, writes and fork-local evidence checks. */
    [syncWithoutView](messages: Message[]): void;
    private localize;
    /** Literal lookup over complete visible groups. */
    find(queries: string[]): {
        id: string;
        tokens: number;
        head: string;
        tail: string;
    }[] & {
        hint?: string;
    };
    /** Submit all disjoint edits together. A hosted call must be the sole pending final call. */
    replace(changes: Replacement[], callId?: string): {
        commit: string;
        receipt: string;
        changes: import("./messages.ts").Edit[];
        messages: Node[];
    };
    /** Report exactly once per completed inference, before executing any requested tools. */
    recordUsage(usage: Usage): void;
    /** Append only to the outgoing request. Set newTurn on the first request after user input. */
    buildTransientNotice(newTurn?: boolean): string | undefined;
    /** Replace text only when a preview is returned. Preserve non-text blocks. */
    maybeOffloadToolOutput(event: ToolOutput): {
        preview: string;
        file: string;
        savedTokens: number;
    } | undefined;
    /** Track a host summary only after the host has persisted it. */
    nativeCompacted(saved?: {
        key: string;
        summary: string;
        prefixIds: string[];
    }): void;
    replacementFor(hostKey: string): string | undefined;
    status(): {
        input: number | undefined;
        peakInput: number | undefined;
        compactionSavedTokens: number;
        savedTokens: number;
        logicalInput: number | undefined;
        cacheObservedRequests: number;
        cacheObservedInput: number;
        cacheHitRate: number | undefined;
        lastCached: number | undefined;
        requests: number;
        reportedCost: number;
        policy_tau: number;
        offload_q: number;
        active_rent: number;
        ewma_compact_out: number;
        ewma_summary_ratio: number;
        compaction_count: number;
        local_compaction_count: number;
        native_compaction_count: number;
        append_count: number;
        fold_count: number;
        delete_count: number;
        archive_miss_count: number;
        offload_reread_count: number;
        bash_ingress_offload_count: number;
        bash_ingress_saved_tokens: number;
        lambda?: number | undefined;
        carry_steps?: number | undefined;
        policy_core: "latest" | "paper-v1" | "experimental";
    };
    completedHostCall(callId: string, prior?: string): {
        messages: Node[];
        sourceNodes: Node[];
        commit: string;
        changes: import("./messages.ts").Edit[];
        receipt: string;
    } | undefined;
    get receipts(): {
        [x: string]: string;
    };
    view(): Node[];
    sources(id: string): Message[];
    /** Explicit recovery counts as a miss. Ordinary inspection stays side-effect free. */
    recover(id: string): Message[];
    historicalNode(id: string): Node | undefined;
    history(): string[];
    at(point: HistoryPoint): Node[];
    fork(options: Pick<ContextOptions, 'session' | 'directory' | 'workspace'> & {
        point: HistoryPoint;
    }): PenroLoop;
}
/** Reassemble neighboring raw units in host order, emitting each shared envelope once. */
export declare function renderMessages<T>(nodes: Node[], originals: Map<string, T>, summary: (node: Node) => T, slice?: (original: T, selected: Message[], first: boolean) => T): T[];
