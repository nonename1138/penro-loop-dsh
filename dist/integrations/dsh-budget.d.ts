import type { DshOptions } from './dsh.ts';
type Host = Record<string, any>;
export interface DshBudgetRoute {
    provider: string;
    model: string;
    contextWindow?: number;
}
export declare function budgetRouteForStep(ctx: Host, session: Host, selection: Host | undefined, signal: AbortSignal | undefined, options: DshOptions): Promise<DshBudgetRoute | string | undefined>;
export declare function modelSettingsFor(ctx: Host, session: Host, agent: Host | undefined, options: DshOptions, useHeadroomDefaults: boolean, selectedModel?: string | DshBudgetRoute): {
    model: string | undefined;
    cost: import("../src/policy-types.ts").ModelCost | undefined;
    usableWindow: number;
};
export {};
