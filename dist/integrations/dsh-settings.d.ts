/**
 * Adapted from the community DSH configuration for the optimized branch.
 *
 * The schema is a hand-written native Schemastery descriptor so the package
 * keeps zero runtime dependencies on Cordis/Schemastery/TypeBox. Every node
 * carries the native marker, `type`, `meta`, and `toJSON()`, and the root
 * implements Standard Schema v1 (`~standard.validate`) used by Cordis.
 * Functions can never be expressed in YAML/JSON settings; `rentCost` and
 * `tokenEstimator` are therefore configured as bounded data and compiled to
 * pure functions here.
 */
import { type PresetInput, type RentCost } from '../src/presets.ts';
import type { PriceRates } from '../src/policy-types.ts';
import type { HostOptions, TokenEstimator } from '../src/spi.ts';
export type DshPreset = PresetInput;
export type DshModelCost = {
    input: number;
    cacheRead: number;
    output: number;
    cacheWrite?: number;
};
export type DshPool = 'done' | 'active' | 'fold';
/**
 * Linear rent model in cached-token equivalents per decision step:
 * `poolMultiplier * (fixed + perSavedToken * savedTokens + perInputToken * inputTokens
 *  + perWindowToken * usableWindow)`.
 */
export interface DshRentCostConfig {
    /** Rent per saved token; default 1 (the identity rent of `latest`). */
    perSavedToken?: number;
    /** Extra rent per current input token; default 0. */
    perInputToken?: number;
    /** Extra rent per usable-window token; default 0. */
    perWindowToken?: number;
    /** Fixed per-step rent; default 0. */
    fixed?: number;
    /** Multipliers for each policy pool; missing pools default to 1. */
    poolMultipliers?: Partial<Record<DshPool, number>>;
}
/**
 * Character-based local token estimator. `characters` uses
 * `max(minimum, ceil(text.length / charsPerToken))`; `default` keeps the
 * built-in o200k_base estimate. (The character estimator is a fast local
 * approximation, not a model tokenizer.)
 */
export type DshTokenEstimatorConfig = {
    kind: 'default';
} | {
    kind: 'characters';
    charsPerToken?: number;
    minimum?: number;
};
/** Serializable and validated form of every host option (plus `root`). */
export interface DshSettingsConfig {
    offload?: boolean;
    /** Directory for private per-session archives; defaults to DSH_HOME/penro-loop. */
    root?: string;
    preset?: DshPreset;
    /** Shorthand for preset latest + lambda 2 + fidelityContract true. Explicit fields win. */
    lightModel?: boolean;
    conservatism?: number;
    lambda?: number;
    activeWorkHysteresis?: number;
    rentCost?: DshRentCostConfig;
    fidelityContract?: boolean;
    usableWindow?: number;
    model?: string;
    cost?: DshModelCost;
    priceRates?: PriceRates;
    pricingCliffTokens?: number;
    cacheWriteMultiplier?: number;
    tokenEstimator?: DshTokenEstimatorConfig;
    /** Fixed to false for DSH: archives remain private under DSH_HOME and are never linked into workspaces. */
    workspaceLink?: false;
}
export interface ResolvedDshSettings {
    root?: string;
    options: HostOptions;
    config: DshSettingsConfig;
}
/**
 * Validate and canonicalize a DSH config value. Only own, known fields are
 * copied; plain JSON-compatible data is returned, so the result can be
 * persisted or hashed. Undefined and null both mean "no overrides".
 */
export declare function normalizeDshSettings(value: unknown): DshSettingsConfig;
/** Compile the declarative linear rent model into the host callback. */
export declare function compileRentCost(config: DshRentCostConfig): RentCost;
/** Compile the declarative token estimator into a bounded pure function. */
export declare function compileTokenEstimator(config: DshTokenEstimatorConfig): TokenEstimator | undefined;
/**
 * Turn a validated DSH config into HostOptions. `lightModel: true` expands to
 * `{ preset: 'latest', lambda: 2, fidelityContract: true }`; explicit fields
 * take precedence. `workspaceLink` is always false for DSH.
 */
export declare function resolveDshSettings(value?: unknown): ResolvedDshSettings;
type DescriptorMeta = {
    description?: string;
    min?: number;
    max?: number;
    step?: number;
    default?: unknown;
};
type Descriptor = {
    type: string;
    meta: DescriptorMeta;
    dict?: Record<string, Descriptor>;
    inner?: Descriptor;
    list?: Descriptor[];
    value?: unknown;
};
/** Native schema object as consumed by Cordis `resolveConfig`, DSH settings and the Config projector. */
export type DshConfigSchema = {
    readonly type: 'object';
    readonly meta: DescriptorMeta;
    readonly dict: Record<string, unknown>;
    toJSON(): Descriptor;
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: 'penro-loop';
        validate(value: unknown): {
            value: DshSettingsConfig;
        } | {
            issues: {
                message: string;
                path?: PropertyKey[];
            }[];
        };
    };
};
/**
 * Build the DSH `Config` schema. Each call returns a fresh object whose
 * validator is the same normalizer used by `resolveDshSettings`, so Cordis
 * receives canonical plain data. `validate` never throws: invalid input is
 * reported as Standard Schema issues.
 */
export declare function createDshConfigSchema(): DshConfigSchema;
export {};
