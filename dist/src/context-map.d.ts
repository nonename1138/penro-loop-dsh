import type { Node } from './messages.ts';
import { textBlocks } from './content.ts';
export { textBlocks };
export declare function isReceiptContent(content: unknown): boolean;
export declare function buildNaturalContextMap(nodes: readonly Node[], singleStageSplitMin: number, minTailTokens: number, estimatedReplacementTokens?: number, maxMapTokens?: number, overrideProtectedTailStartId?: string, markProtectedTail?: boolean): {
    protectedTailStartId: string;
    compressibleWorkTokens: number;
    structuralRewriteSuffixTokens: number;
    interleavedKeptTokens: number;
    summaryCount: number;
    summaryTokens: number;
    summarySpan: string;
    prefixRawTokens: number;
    mapText: string;
    lineCount: number;
    mapTokens: number;
};
export type NaturalMapResult = ReturnType<typeof buildNaturalContextMap>;
type NoticeDecision = {
    urgent: boolean;
    headroom: number;
    foldOnly: boolean;
    foldDue: boolean;
    targetNetK: number;
    pricingLimited?: boolean;
};
export declare function renderContextNotice(decision: NoticeDecision, map: NaturalMapResult, options?: {
    showTargetK?: boolean;
}): string;
