import type { HostOptions, PenroLoop } from '../src/spi.ts';
export type DashboardPreset = 'latest' | 'paper-v1' | 'experimental';
export interface DashboardCompactionRecord {
    id: string;
    kind: 'append' | 'fold' | 'delete' | 'native' | 'summary';
    at?: number | string;
    tokensRemoved?: number;
    tokensAdded?: number;
    summaryId?: string;
    label?: string;
}
export interface DashboardOffloadRecord {
    id: string;
    at?: number | string;
    tool?: string;
    tokens?: number;
    savedTokens?: number;
    preview?: string;
}
export interface DashboardRecoveryRecord {
    id: string;
    kind: 'group' | 'offload';
    at?: number | string;
    label?: string;
    tokens?: number;
}
export interface DashboardData {
    /** Optional; when present it must equal the requested current Session. */
    sessionId?: string;
    /** `/penro panel on|off`; the native Session panel section is shown by default. */
    panelVisible?: boolean;
    frozen: boolean;
    pending?: boolean;
    problem?: string;
    preset: DashboardPreset;
    usableWindow: number;
    model?: string;
    busy?: boolean;
    input?: number;
    peakInput?: number;
    logicalInput?: number;
    savedTokens?: number;
    compactionSavedTokens?: number;
    offloadSavedTokens?: number;
    cacheHitRate?: number;
    cacheObservedRequests?: number;
    cacheObservedInput?: number;
    requests?: number;
    presetChoices?: Array<{
        value: DashboardPreset;
        label?: string;
        description?: string;
    }>;
    counters?: {
        compactions?: number;
        localCompactions?: number;
        nativeCompactions?: number;
        append?: number;
        fold?: number;
        delete?: number;
        archiveMisses?: number;
        offloads?: number;
        offloadRereads?: number;
    };
    policy?: {
        tau?: number;
        offloadQ?: number;
        activeRent?: number;
        ewmaCompactOut?: number;
        ewmaSummaryRatio?: number;
        lambda?: number;
        carrySteps?: number;
        hysteresis?: number;
        fidelityContract?: boolean;
    };
    /** All USD figures are estimates unless `reported` is explicitly true. */
    cost?: {
        actualUsd?: number;
        baselineUsd?: number;
        savedUsd?: number;
        reported?: boolean;
        pricingSource?: 'custom' | 'model' | 'reference';
        currency?: string;
        note?: string;
        usage?: {
            uncachedInput?: number;
            cachedInput?: number;
            cacheWrite?: number;
            output?: number;
        };
    };
    records?: {
        compactions?: DashboardCompactionRecord[];
        offloads?: DashboardOffloadRecord[];
        recoveries?: DashboardRecoveryRecord[];
    };
    capabilities?: {
        recoverGroup?: boolean;
    };
}
export interface DashboardSnapshot extends Omit<DashboardData, 'panelVisible' | 'preset' | 'usableWindow'> {
    sessionId: string;
    panelVisible: boolean;
    preset: DashboardPreset;
    usableWindow: number;
    revision: number;
    updatedAt: number;
}
export type DashboardControl = {
    action: 'set-preset';
    preset: DashboardPreset;
} | {
    action: 'set-frozen';
    frozen: boolean;
} | {
    action: 'set-panel';
    panel: boolean;
} | {
    action: 'recover-group';
    id: string;
};
export interface DashboardControlData {
    text?: string;
    preset?: DashboardPreset;
    panel?: boolean;
    frozen?: boolean;
    count?: number;
}
export type DashboardControlResult = {
    ok: true;
    data?: DashboardControlData;
} | {
    ok: false;
    code?: string;
    message: string;
};
export interface DashboardVersionItem {
    commit: string;
    index?: number;
    active?: boolean;
    label?: string;
    createdAt?: number | string;
    messageCount?: number;
    summaryCount?: number;
}
export interface DashboardGroupItem {
    id: string;
    text?: string;
    tokens?: number;
    sourceIds?: string[];
    commit?: string;
    active?: boolean;
}
export interface DashboardOffloadItem {
    id: string;
    createdAt?: number | string;
    tool?: string;
    sizeBytes?: number;
    tokens?: number;
    savedTokens?: number;
    preview?: string;
}
export interface DashboardVersionEntry {
    id: string;
    kind?: string;
    role?: string;
    text?: string;
}
export interface DashboardGroupSource {
    id: string;
    role?: string;
    preview?: string;
    text?: string;
}
export interface DashboardGroupDetail {
    id: string;
    text: string;
    offset: number;
    nextOffset?: number;
    sourceOffset: number;
    nextSourceOffset?: number;
    sources: DashboardGroupSource[];
}
export interface DashboardOffloadDetail {
    id: string;
    /** Page text beginning at the requested offset (at most 12000 characters). */
    content: string;
    offset: number;
    /** Character offset for the next page; omit when the text is exhausted. */
    nextOffset?: number;
}
type ListPage = {
    cursor?: string;
    limit?: number;
    query?: string;
};
export type DashboardBrowseRequest = ({
    kind: 'versions';
} & ListPage) | ({
    kind: 'version';
    commit: string;
} & ListPage) | ({
    kind: 'groups';
} & ListPage) | {
    kind: 'group';
    id: string;
    offset?: number;
    sourceOffset?: number;
    commit?: string;
} | ({
    kind: 'offloads';
} & ListPage) | {
    kind: 'offload';
    id: string;
    offset?: number;
};
export type DashboardBrowseResult = {
    ok: true;
    kind: 'versions';
    items: DashboardVersionItem[];
    nextCursor?: string;
} | {
    ok: true;
    kind: 'version';
    commit: string;
    items: DashboardVersionEntry[];
    nextCursor?: string;
} | {
    ok: true;
    kind: 'groups';
    items: DashboardGroupItem[];
    nextCursor?: string;
} | {
    ok: true;
    kind: 'group';
    group: DashboardGroupDetail;
} | {
    ok: true;
    kind: 'offloads';
    items: DashboardOffloadItem[];
    nextCursor?: string;
} | {
    ok: true;
    kind: 'offload';
    offload: DashboardOffloadDetail;
} | {
    ok: false;
    code?: string;
    message: string;
};
export type DashboardBrowseResponse = {
    ok: true;
    items: unknown[];
    nextCursor?: string;
} | {
    ok: true;
    group: unknown;
} | {
    ok: true;
    offload: unknown;
} | {
    ok: false;
    code?: string;
    message: string;
};
/** Implemented by the live DSH adapter. It owns the Session/core lookup and archive access. */
export interface DashboardAdapter {
    /** Return data only for this current live Session; throw or return undefined when it is not active. */
    read(sessionId: string): DashboardData | Promise<DashboardData> | undefined | Promise<DashboardData | undefined>;
    /** Apply one user control to exactly this Session's live Penro state. */
    control(sessionId: string, action: DashboardControl): DashboardControlResult | Promise<DashboardControlResult>;
    /** Read one page of this Session's private archive; offsets are character offsets. */
    browse?(sessionId: string, request: DashboardBrowseRequest): DashboardBrowseResponse | Promise<DashboardBrowseResponse>;
    /** Optional change notifier. Without it the bridge polls at 1.5 seconds. */
    subscribe?(sessionId: string, onChange: () => void): void | (() => void);
}
export declare const DASHBOARD_PACKAGE = "penro-loop";
export declare const DASHBOARD_SERVICE = "penroDashboard";
export declare const DASHBOARD_NS = "penroDashboard";
export declare const DASHBOARD_TEXT_LIMIT = 12000;
type Host = Record<string, any>;
/** DSH Session identities are opaque; permit their normal id characters but not path segments or controls. */
export declare function isDashboardSessionId(value: unknown): value is string;
/** Validate and detach one control action before it reaches the adapter. */
export declare function parseDashboardControl(value: unknown): DashboardControl;
/** Validate and detach one archive browse request before it reaches the adapter. */
export declare function parseDashboardBrowse(value: unknown): DashboardBrowseRequest;
/** Build the wire value emitted by the bridge; the adapter supplies only the data fields. */
export declare function buildDashboardSnapshot(sessionId: string, data: unknown, revision: number): DashboardSnapshot;
/** Exported for the Client contract and offline checks; identical ids and parameter layout. */
export declare const DASHBOARD_DESCRIPTORS: readonly Readonly<{
    cancellation?: {
        parameter: "signal";
    } | undefined;
    mode?: "stream" | undefined;
    id: `penro-loop#penroDashboard/${string}`;
    service: "penroDashboard";
    namespace: "penroDashboard";
    method: string;
    invocation: {
        kind: "direct";
    };
    parameters: Readonly<{
        name: string;
        wire: string;
        source: "json";
        codec: Readonly<{
            mode: "strict";
            typeSymbol: `penro-loop#dashboard/${string}`;
            create: () => {
                parse: (value: unknown) => unknown;
            };
        }>;
        description: string;
    }>[];
    result: Readonly<{
        mode: "strict";
        typeSymbol: `penro-loop#dashboard/${string}`;
        create: () => {
            parse: (value: unknown) => unknown;
        };
    }>;
}>[];
/** Register the dashboard service on the installed Host Typert registry. */
export declare function registerDashboard(ctx: Host, adapter: DashboardAdapter, extraInvocations?: readonly unknown[]): () => void;
/** Owned by the per-session host adapter. The RPC layer never resolves a directory from a wire session ID. */
export interface DisplayState {
    core: PenroLoop;
    panel: boolean;
    frozen: boolean;
    pending?: boolean;
    problem?: string;
    usableWindow: number;
    model?: string;
    busy?: boolean;
    coord?: {
        locked: boolean;
        invalidateNotices?(): void;
    };
    records: Required<NonNullable<DashboardData['records']>>;
    usage: {
        uncachedInput: number;
        cachedInput: number;
        cacheWrite: number;
        output: number;
        avoided: number;
        estimatedUsd?: number;
        savedUsd?: number;
    };
}
export declare function dashboard(state: DisplayState, options?: HostOptions): DashboardData;
/** Only an explicit model recovery updates the engine's archive-miss policy. */
export declare function recover(state: DisplayState, id: string): string;
export declare function readOutput(core: PenroLoop, id: string): string;
/** Model reads share the dashboard's bounded decoder, but reject offsets beyond EOF. */
export declare function readOutputPage(core: PenroLoop, id: string, offset?: number): {
    nextOffset?: number | undefined;
    content: string;
    offset: number;
};
export declare function browse(core: PenroLoop, request: DashboardBrowseRequest): DashboardBrowseResult;
export {};
