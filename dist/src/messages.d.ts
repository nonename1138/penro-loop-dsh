import type { EvidenceIndex } from './evidence.ts';
/** Standard content blocks accepted by the public SPI; host adapters translate provider dialects here. */
export type ContentBlock = {
    type: 'text';
    text: string;
} | {
    type: 'tool_call';
    name: string;
    arguments?: unknown;
} | {
    type: 'tool_result';
    content: MessageContent;
} | {
    type: 'thinking';
    text?: string;
} | {
    type: string;
    [key: string]: unknown;
};
/** Plain strings are always literal text; structured blocks must be passed as an array. */
export type MessageContent = string | ContentBlock[];
/** Public message facts. Provider-specific objects stay in the host. */
export interface Message {
    id: string;
    role: string;
    content: MessageContent;
    calls?: string[];
    resultFor?: string;
    /** Failure of the result identified by resultFor, or per-call flags for batched results. */
    isError?: boolean;
    resultErrors?: Record<string, boolean>;
    replacement?: string;
    /** A slice of a shared host message; host identity itself never changes. */
    part?: string;
    bodyContent?: string;
    callContents?: Record<string, string>;
    resultContents?: Record<string, string>;
}
export interface Node {
    id: string;
    messages?: Message[];
    text?: string;
    sources: string[];
    /** Optional, written by the archive adapter; absent in original journals. */
    evidence?: EvidenceIndex;
    complete: boolean;
    commit?: string;
    hostKey?: string;
}
export interface Edit {
    sources: string[];
    replacement: string | null;
    order: number;
    insertAfter?: boolean;
}
export interface State {
    session: string;
    nextId: number;
    nodes: Record<string, Node>;
    base: string[];
    edits: Edit[];
    omittedCalls?: string[];
    /** Successful self-consuming calls, mapped to their independent receipt text. */
    receipts?: Record<string, string>;
    commit?: string;
    origin?: {
        directory: string;
        session: string;
        commit?: string;
        through?: string;
        excludedParts?: string[];
    };
}
/** Preserve each host message and actual order; never gather separated fragments. */
export declare function messageSlices(message: Message): Message[];
export declare function messageIdentity(message: Message): string;
/** A selectable tool block is the smallest contiguous span closing every call it contains. */
export declare function groupMessages(messages: Message[], consumedCalls?: ReadonlySet<string>): Message[][];
export declare function isComplete(messages: Message[]): boolean;
/** Accepted replacements remain in force when the host retains only some sources. */
export declare function applyEdit(current: string[], edit: Edit): string[];
/** Replay accepted replacements on the supplied host list. */
export declare function currentIds(state: State): string[];
export declare function selectRange(current: string[], start: string, end: string): string[];
/** Resolve source references for readers without changing the current list. */
export declare function sourceMessages(state: State, id: string): Message[];
