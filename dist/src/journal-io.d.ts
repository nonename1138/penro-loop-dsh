/** A batch is one complete JSON record: a torn write exposes none of its events. */
export declare function journalEvents(record: unknown): readonly unknown[];
/** Atomic publication on the same local volume; never expose a partial projection. */
export declare function atomicWritePrivate(path: string, contents: string): void;
/**
 * The JSONL remains the sole source of truth. SQLite contributes only its OS-released,
 * cross-process LOCAL-file lock; no records are stored in the sidecar. No stale PID
 * guessing and no lock retry loop on the request path. Do not share this over NFS.
 */
export declare class JournalFile {
    private readonly file;
    private readonly guard;
    private position;
    constructor(path: string);
    private withLock;
    replay(accept: (event: unknown) => void): void;
    /** A stale writer must not rewind a derived manifest even when it has no new events. */
    publishDerived(path: string, text: string): void;
    appendMany(events: readonly unknown[]): void;
    append(event: unknown): void;
}
