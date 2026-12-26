import type { Node } from './messages.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
export type TokenEstimator = (text: string) => number;
export declare const estimators: AsyncLocalStorage<TokenEstimator | undefined>;
export declare function markOwnedNodes<T extends readonly Node[]>(nodes: T): T;
export declare const estimateMethod = "o200k_base / visible text only / estimate";
export declare function nodeText(node: Node): string;
export declare function estimateTextTokens(text: string): number;
/** Byte BPE never emits more normal tokens than UTF-8 bytes. Custom estimators need not obey that bound. */
export declare function fitsTokenBudget(text: string, budget: number): boolean;
export declare function estimateNodeTokens(node: Node): number;
export declare function estimateNodesTokens(nodes: Node[]): number;
