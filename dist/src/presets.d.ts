export type Preset = 'latest' | 'paper-v1' | 'experimental';
export type PresetInput = Preset | 'vnext';
export type RentCost = (sample: {
    pool: 'done' | 'active' | 'fold';
    inputTokens: number;
    savedTokens: number;
    usableWindow: number;
}) => number;
export interface PolicyOptions {
    preset?: PresetInput;
    conservatism?: number;
    lambda?: number;
    /** Positive multiplier for the initial active-work trigger. Frozen at 2 for paper-v1. */
    activeWorkHysteresis?: number;
    /** Per-step savings in cached-token equivalents, including local latency and memory costs. */
    rentCost?: RentCost;
}
export declare const DEFAULT_ACTIVE_WORK_HYSTERESIS = 2;
export declare const lightModel: {
    readonly preset: "latest";
    readonly lambda: 2;
    readonly fidelityContract: true;
};
export declare const fidelityContract: string;
export declare function resolvePreset(value?: string): Preset;
export declare function policySettings(options: PolicyOptions): {
    preset: "paper-v1";
    lambda: number;
    activeWorkHysteresis: number;
    rentCost: undefined;
} | {
    preset: "latest" | "experimental";
    lambda: number;
    activeWorkHysteresis: number;
    rentCost: RentCost | undefined;
};
