type Host = Record<string, any>;
export declare const identityDiagnostic = "DSH message identity is ambiguous. Current Penro groups and edits are unavailable; the original DSH session is unchanged.";
export declare class DshIdentityError extends Error {
    constructor();
}
export declare function eventMessage(event: Host | undefined): Host | undefined;
export declare class DshEventIndex {
    readonly bySeq: Map<number, string>;
    readonly rawBySeq: Map<number, string>;
    private readonly tools;
    readonly first: Map<string, number>;
    readonly duplicates: Map<string, number[]>;
    legacyAmbiguous: boolean;
    bad: boolean;
    record(event: Host): void;
    surface(session: Host): {
        seq: number;
        msg: Host;
        id: string;
    }[];
}
export {};
