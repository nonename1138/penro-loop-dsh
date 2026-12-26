export type Entry = {
    cue: string;
    count: number;
    ref: string;
};
export declare const label: (entry: Entry) => string;
export declare function catalog(root: string, id: string, entries: Entry[], prefix: string, inline?: number, page?: number): {
    text: string;
    depth: number;
};
