import type { Node } from './messages.ts';
export type ReadableLayout = [logicalLine: number, ...chunkLengths: number[]][];
export declare function readableFact(node: Node, layout?: ReadableLayout): string | undefined;
export declare function forkEvidence(selected: ReadonlyMap<string, Node>, facts: ReadonlyMap<string, Node>, layouts: ReadonlyMap<string, ReadableLayout>, directory: string): Map<string, {
    node: Node;
    layout: ReadableLayout;
}>;
