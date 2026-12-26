import { type Preset } from './presets.ts';
import type { MessageContent, Node } from './messages.ts';
export declare function boundaries(contents: MessageContent[]): {
    head: string;
    tail: string;
};
type Hit = {
    id: string;
    tokens: number;
    head: string;
    tail: string;
};
type RecordRow = Hit & {
    selectable: boolean;
    messages?: {
        content: MessageContent;
    }[];
    content?: string;
};
export declare function searchCurrent(rows: RecordRow[], queries: string[], preset?: Preset): Hit[] & {
    hint?: string;
};
/** Only returned matches need token counts and snippets; no cross-call state or stale IDs. */
export declare function findCurrent(nodes: readonly Node[], queries: string[], preset: Preset): Hit[] & {
    hint?: string;
};
export declare function formatHits(hits: ReturnType<typeof searchCurrent>): string;
export {};
