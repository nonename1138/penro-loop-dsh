import type { Edit, Node } from './messages.ts';
export declare function withContextInstructions(system: string | undefined, instructions: string): string;
export declare function summaryMessage(node: Node): string;
export declare function replacementReceipt(changes: Pick<Edit, 'sources' | 'replacement'>[], preparationIndex?: number, explicitPreparation?: boolean): string;
export declare function receiptMessage(text: string): string;
