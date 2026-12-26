import { type Node, type State } from './messages.ts';
/** Durable journal state changed even though the rebuildable manifest could not be published. */
export declare class CommittedProjectionError extends Error {
    readonly committed = true;
    constructor(cause: unknown);
}
export declare class Storage {
    readonly directory: string;
    private readonly journal;
    private facts;
    private readonly pinnedLayouts;
    private readonly factIds;
    private originals;
    private saved;
    private live;
    private readonly firstPrefix;
    private readonly spine;
    private active;
    private sequence;
    private lastVersion;
    constructor(directory: string);
    private accept;
    /** Assemble immutable events before taking one lock and one durable journal append. */
    private stage;
    private originalNodes;
    load(session: string): State;
    private stageLive;
    private stageOriginals;
    append(state: State, added: Node[]): void;
    publish(state: State): void;
    private publishCache;
    private stageVersion;
    commit(candidate: State, _summaries: Node[], _message?: string): string;
    activate(commit: string, state?: State): void;
    /** Read small immutable metadata without cloning a full historical context. */
    hasReceiptAt(version: string, callId: string): boolean;
    editCountAt(version: string): number;
    readVersion(commit: string): State;
    private chain;
    versions(): string[];
    versionAtNode(id: string, summary: boolean): string | undefined;
    baseThrough(id: string): string[];
    seed(state: State, parent: Storage): string;
}
