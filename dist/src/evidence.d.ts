import type { Entry } from './catalog.ts';
/** Revision-relative line slices. Paths and rendered labels do not identify a source. */
type Slice = [revision: string, offset: number, length: number];
type Span = {
    cue: string;
    count: number;
    slices: Slice[];
};
export type EvidenceIndex = {
    version: 1;
    prefix: string;
    bodyEnd: number;
    spans: Span[];
};
type Record = {
    revision: string;
    first_line: number;
    last_line: number;
};
export declare function evidenceCodec(records: readonly Record[], prefix: string, root: string): {
    capture(entries: readonly Entry[]): Span[];
    render(index: EvidenceIndex): Entry[];
};
export {};
