/**
 * Penro Loop paper-v1 Unified Expected-Value Context Policy Core (Low-Coupling 3-Layer Module)
 *
 * - Layer 1 (`inventoryContext`): pure objective topology partition, zero thresholds or estimators.
 * - Layer 2 (`PolicyController`): pure expected-value economics + physical safety valve, delegating
 *   all online adaptation and [min, max] bounds to `SessionEstimators` (`./policy-estimators.ts`).
 * - Layer 3 (`renderDecisionNotice`, `validateDeletionBoundary`): pure obedient view & multi-span guard.
 */
export { POLICY_PRIORS, SessionEstimators } from './policy-estimators.ts';
import { type PolicyOptions } from './presets.ts';
import type { PriceRates } from './policy-types.ts';
export type { PriceRates } from './policy-types.ts';
export type PolicyNode = {
    id: string;
    kind: 'user' | 'work' | 'summary' | 'receipt';
    tokens: number;
    complete: boolean;
};
export type PolicyConfig = PolicyOptions & {
    usableWindow: number;
    cliff?: number;
    cliffMultiplier?: number;
    rates: PriceRates;
    cacheWriteMultiplier?: number;
    readHardCapTokens?: number;
};
export type CompactionEvent = {
    kind: 'append' | 'fold' | 'delete';
    pool?: 'done' | 'active' | 'fold';
    removedTokens: number;
    summaryTokens: number;
    removedSummaryCount: number;
    removedSummaryTokens?: number;
    compactionOutputTokens?: number;
};
export type ContextInventory = {
    completedNodes: PolicyNode[];
    activeWorkNodes: PolicyNode[];
    summaryNodes: PolicyNode[];
    completedTokens: number;
    activeTotalTokens: number;
    summaryTokens: number;
    summaryCount: number;
    postDoneNonWorkTokens: number;
    postSummarySuffixTokens: number;
};
export type PolicyDecision = {
    shouldNotify: boolean;
    mode: 'none' | 'done' | 'active' | 'fold' | 'cliff' | 'urgent';
    urgent: boolean;
    piggybackFold: boolean;
    emergencyTailRelaxed: boolean;
    tauSteps: number;
    brakingMargin: number;
    protectedCount: number;
    protectedTokens: number;
    activeOlderTokens: number;
    inventory: ContextInventory;
    removableTokens: number;
    candidateIds: string[];
    authorizedIds: string[];
    authorizedWorkIds: string[];
    authorizedSummaryIds: string[];
    foldOnlyAuthorized: boolean;
    allowedUpToId?: string;
    protectedTailStartId?: string;
    notice: string;
};
/** [Exact Price Accounting] Cache-equivalent cost of 1 compaction turn + suffix KV cache rewrite. */
export declare function computeFixedCompactionCost(rates: PriceRates, cacheWriteMultiplier: number, inputAfter: number, compactOutputTokens: number, suffixRewriteTokens: number): number;
/** [Exact Price Accounting] Cache-equivalent cost of 1 re-read round trip (plus reloading itemTokens). */
export declare function computeReworkCost(rates: PriceRates, cacheWriteMultiplier: number, latestTokens: number, itemTokens?: number): number;
export declare function measuredPreviewFloorBase(actualPreviewTokens: number, contentPreviewTokens?: number): number;
/** [Exact Price Accounting] Optimal bash ingress offload threshold with exact carryFactor = rIn*cw/rC + carryCalls. */
export declare function shouldOffloadMeasuredIngress(rates: PriceRates, cacheWriteMultiplier: number, latestTokens: number, carryCalls: number, totalTokens: number, actualPreviewTokens: number, qOffload: number, readHardCap: number, contentPreviewTokens?: number): boolean;
export declare function computeBashIngressThreshold(rates: PriceRates, cacheWriteMultiplier: number, latestTokens: number, carryCalls: number, previewTokens: number, qOffload?: number, readHardCap?: 12000): number;
export declare function inventoryContext(nodes: readonly PolicyNode[]): ContextInventory;
export declare class PolicyController {
    private cfg;
    private est;
    private settings;
    private rentDone;
    private rentActive;
    private rentSummary;
    private rentMixed;
    private justCompacted;
    private lastUrgentHeadroom?;
    private lastCliffHeadroom?;
    private activeSplitUnlocked;
    private foldAuthorized;
    private foldOnlyLatch;
    private emergencyTailStartId?;
    constructor(cfg: PolicyConfig);
    getCarrySteps(): number;
    registerOffload(): number | undefined;
    registerReread(registeredAt?: number): void;
    updateConfig(cfg: PolicyConfig): void;
    updateRates(rates: PriceRates): void;
    getCompactOut(): number;
    getActiveRent(): number;
    getReuseTau(): number;
    getOffloadPrior(): number;
    getSummaryRatio(): number;
    onUserTurn(): void;
    onReuseObserved(distanceSteps: number, isArchiveMiss?: boolean): false | void;
    onOffloadOutcome(reread: boolean): void;
    onCompacted(ev: CompactionEvent | (Omit<CompactionEvent, 'kind'> & {
        kind: 'native';
    })): void;
    decide(nodes: readonly PolicyNode[], latestTokens: number): PolicyDecision;
}
export declare function renderDecisionNotice(decision: PolicyDecision): string;
/** Validates contiguous work slice, contiguous summary slice, or valid piggyback (summary slice + work slice). */
export declare function validateDeletionBoundary(decision: PolicyDecision, requestedIds: readonly string[]): boolean;
