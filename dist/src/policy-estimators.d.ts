/**
 * Bounded Cold-Start & Online-Adaptive Estimators for Penro Loop paper-v1
 *
 * Isolates all empirical cold-start priors, online smoothing, Winsorization,
 * and strict [min, max] anti-oscillation clamps away from economic decision logic.
 */
import { type PresetInput } from './presets.ts';
export type CompactionObservation = {
    kind: 'append' | 'fold' | 'delete';
    pool?: 'done' | 'active' | 'fold';
    removedTokens: number;
    removedSummaryTokens?: number;
    summaryTokens: number;
    /** Optional API output_tokens (includes reasoning tokens when available). */
    compactionOutputTokens?: number;
};
/**
 * Centralized Prior & Constant Registry (Zero inline magic numbers outside this table).
 * Cold-start priors are measured from real conversation and coding logs and adapted online.
 */
export declare const POLICY_PRIORS: {
    readonly INIT_REUSE_TAU: 10;
    readonly TAU_MIN: 4;
    readonly TAU_MAX: 40;
    readonly TAU_MAX_STEP_DELTA: 8;
    readonly EWMA_TAU_ALPHA: 0.25;
    readonly ARCHIVE_FEEDBACK_DECAY: 0.9;
    readonly ARCHIVE_MISS_BOOST: 1.35;
    readonly INIT_STEP_DELTAS: readonly number[];
    readonly DELTA_WINDOW_LEN: 20;
    readonly INIT_OFFLOAD_ALPHA: 1;
    readonly INIT_OFFLOAD_BETA: 9;
    readonly OFFLOAD_MAX_EFFECTIVE_N: 20;
    readonly DEFAULT_PREVIEW_TOKENS: 650;
    readonly PREVIEW_METADATA_FLOOR_TOKENS: 90;
    readonly DEFAULT_RELOAD_SLICE_TOKENS: 1000;
    readonly MIN_PAYBACK_CALLS: 20;
    readonly PAYBACK_TAU_MULT: 3;
    readonly ERROR_INGRESS_FLOOR_TOKENS: 8000;
    readonly OFFLOAD_Q_MAX: 0.85;
    readonly INIT_COMPACT_OUT: 1000;
    readonly COMPACT_OUT_MIN: 300;
    readonly COMPACT_OUT_MAX: 4500;
    readonly INIT_SUMMARY_RATIO: 0.08;
    readonly SUMMARY_RATIO_MIN: 0.03;
    readonly SUMMARY_RATIO_MAX: 0.35;
    readonly INIT_FOLD_RATIO: 0.4;
    readonly FOLD_RATIO_MIN: 0.15;
    readonly FOLD_RATIO_MAX: 0.7;
    readonly EWMA_RATIO_ALPHA: 0.3;
    readonly ACTIVE_SKI_RENTAL_MULT: 2;
    readonly DEFAULT_CLIFF_MULT: 2;
    readonly ROUNDTRIP_IN_TOKENS: 400;
    readonly ROUNDTRIP_OUT_TOKENS: 350;
    readonly SUFFIX_TEXT_TOKENS: 600;
    readonly USER_TURN_PADDING: 400;
    readonly DEFAULT_READ_HARD_CAP: 12000;
    readonly MAX_BRAKING_READS: 2;
    readonly MAX_BRAKING_FRACTION: 0.35;
    readonly BRAKING_P90_MULT: 2;
    readonly FOLD_OUTPUT_CAP: 4500;
};
/**
 * Self-contained online estimator bank with strict [min, max] bounds and Winsorization.
 * Zero knowledge of policy rules or deletion guards.
 */
export declare class SessionEstimators {
    private tau;
    private baseTau;
    private deltas;
    private offloadAlpha;
    private offloadBeta;
    private ewmaCompactOut;
    private ewmaSummaryRatio;
    private ewmaFoldRatio;
    private prevLatest?;
    private stageCalls;
    private doneCompactions;
    private archiveMisses;
    private readonly paper;
    private readonly experimental;
    private missedThisTurn;
    private mixedRatio;
    private carrySteps;
    private intervalSteps;
    private offloadDiscounts;
    constructor(preset?: PresetInput);
    getCarrySteps(): number;
    registerOffload(): number | undefined;
    registerReread(registeredAt?: number): void;
    getTau(): number;
    getDonePaybackTau(): number;
    getCompactOut(): number;
    getSummaryRatio(): number;
    getFoldRatio(): number;
    getDoneMissRate(): number;
    getOffloadPrior(): number;
    onUserTurn(): void;
    private decayFeedback;
    observeStep(latestTokens: number, readHardCap: number): void;
    /** Online adaptation of reuse horizon tau with Winsorization, rate damping, and [TAU_MIN, TAU_MAX] clamp. */
    observeReuse(distanceSteps: number, isArchiveMiss?: boolean): false | void;
    /** Beta-Binomial update with strict effective sample cap <= OFFLOAD_MAX_EFFECTIVE_N (20). */
    observeOffload(reread: boolean): void;
    /** Updates compaction output & ratios; ignores pure-delete (summaryTokens=0) so ratios never collapse to 0. */
    observeCompaction(obs: CompactionObservation): void;
    getStepStats(): {
        gMean: number;
        gP90: number;
        gMax: number;
    };
    /** Strictly bounded braking margin: [min(readHardCap, 0.35*W), min(2*readHardCap, 0.35*W)]. */
    getBrakingMargin(usableWindow: number, readHardCap: number): number;
    expectedSummaryOut(removedTokens: number): number;
    expectedFoldOut(summaryTokens: number, mixed?: boolean): number;
}
