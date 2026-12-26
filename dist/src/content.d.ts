import type { MessageContent } from './messages.ts';
/** Visible plain text extracted from text blocks, or the literal string unchanged. */
export declare function textBlocks(content: unknown): string;
export declare function firstToolCall(content: MessageContent): {
    name: string;
    arguments?: unknown;
} | undefined;
/** Visible text shared by token estimates and literal lookup. */
export declare function visibleContent(content: MessageContent): string;
