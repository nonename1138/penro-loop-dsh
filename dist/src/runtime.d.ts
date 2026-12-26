import { type Edit, type Message, type Node } from './messages.ts';
import { Storage } from './storage.ts';
import { type HistoryPoint } from './history.ts';
export interface Change {
    start_id: string;
    end_id: string;
    replacement_file?: string | null;
    replacement_markdown?: string;
    evidence?: Node['evidence'];
}
export declare const syncWithoutView: unique symbol;
export declare const programReads: WeakMap<object, (tool: string) => (path: string) => void>;
export declare const borrowPolicyView: (runtime: Runtime) => Node[];
export declare class Runtime {
    #private;
    readonly storage: Storage;
    nextSummaryId(offset: number): string;
    private state;
    private readonly workspace;
    constructor(session: string, directory: string, workspace: string);
    get isFork(): boolean;
    /** Host supplies its current messages, with stable message identities. */
    sync(messages: Message[]): Node[];
    reconcile(messages: Message[]): void;
    /** Anchor the correction at the current tail, leaving earlier summaries byte-for-byte intact. */
    appendCorrection(target: string, text: string, callId?: string): {
        messages: Node[];
        commit: string;
        changes: Edit[];
    };
    replace(changes: Change[], omittedCall?: string, activeCall?: string, receiptSuffix?: string, rejectIdenticalSummary?: boolean, explicitPreparation?: boolean): {
        messages: Node[];
        commit: string;
        changes: Edit[];
    };
    prepare(changes: Change[], hostKey?: string, omittedCall?: string, activeCall?: string, receiptSuffix?: string, rejectIdenticalSummary?: boolean, explicitPreparation?: boolean): {
        messages: Node[];
        commit: string;
        changes: Edit[];
    };
    adopt(commit: string): void;
    get receipts(): Readonly<Record<string, string>>;
    /** Reconcile an already accepted immutable host tool-call ID after losing its response. */
    completedHostCall(callId: string, prior?: string): {
        commit: string;
        changes: Edit[];
        receipt: string;
        sourceNodes: Node[];
        messages: {
            commit: string;
            id: string;
            messages?: Message[];
            text?: string;
            sources: string[];
            evidence?: import("./evidence.ts").EvidenceIndex;
            complete: boolean;
            hostKey?: string;
        }[];
    } | undefined;
    get omittedCalls(): readonly string[];
    view(): Node[];
    historicalNode(id: string): Node | undefined;
    summaryIndex(): {
        id: string;
        file: string;
        sources: string[];
    }[];
    sources(id: string): Message[];
    replacementFor(hostKey: string): string | undefined;
    /** Map a host-selected region onto whole nodes in the effective list. */
    project(messages: Message[]): Node[];
    history(): string[];
    versionOf(id: string): string | undefined;
    at(point: HistoryPoint): Node[];
    fork(options: {
        session: string;
        directory: string;
        point: HistoryPoint;
    }): void;
}
