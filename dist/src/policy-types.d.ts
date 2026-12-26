/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import type { PolicyOptions } from './presets.ts';
export type PriceRates = [number, number, number];
export type CompactionCommitEvent = {
    kind: 'append' | 'fold' | 'delete' | 'native';
    newSummaryTokens: number[];
    removedSummaryCount: number;
    removedNodeCount: number;
    removedSummaryTokens?: number;
    removedTokens?: number;
    pool?: 'fold' | 'done' | 'active';
    compactionOutputTokens?: number;
    logicalRewriteTokens?: number;
};
export type EngineOptions = PolicyOptions & {
    archiveRoot?: string;
    window: number;
    unified: {
        priceRates?: PriceRates;
        pricingCliffTokens?: number;
        cacheWriteMultiplier?: number;
        showTargetK?: boolean;
    };
};
export type SafetyValveState = {
    active: boolean;
    advisoryOnly: boolean;
    allowFold: boolean;
};
export type ModelCard = {
    rates: PriceRates;
    pricingCliffTokens?: number;
};
export type ModelCost = {
    input: number;
    cacheRead: number;
    output: number;
    cacheWrite?: number;
};
export declare function normalizeModelId(model?: string): string;
export declare function resolvePricingCliff(model?: string): number | undefined;
export declare function resolvePriceRates(model?: string, explicit?: PriceRates, cost?: ModelCost): PriceRates;
