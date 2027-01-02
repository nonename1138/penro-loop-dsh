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
import { lightModel, type PresetInput, type RentCost } from '../src/presets.ts';
import type { PriceRates } from '../src/policy-types.ts';
import type { HostOptions, TokenEstimator } from '../src/spi.ts';

export type DshPreset = PresetInput;
export type DshModelCost = { input: number; cacheRead: number; output: number; cacheWrite?: number };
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
export type DshTokenEstimatorConfig =
  | { kind: 'default' }
  | { kind: 'characters'; charsPerToken?: number; minimum?: number };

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

/** Largest coefficient accepted for a declarative rent model. */
const MAX_RENT_COEFFICIENT = 1_000_000_000;
/** Largest characters-per-token ratio accepted for the character estimator. */
const MAX_CHARS_PER_TOKEN = 1_000_000;

const PRESETS = ['latest', 'vnext', 'paper-v1', 'experimental'] as const;
const RENT_KEYS = ['perSavedToken', 'perInputToken', 'perWindowToken', 'fixed', 'poolMultipliers'] as const;
const POOLS = ['done', 'active', 'fold'] as const;
const TOP_KEYS = [
  'offload',
  'root',
  'preset',
  'lightModel',
  'conservatism',
  'lambda',
  'activeWorkHysteresis',
  'rentCost',
  'fidelityContract',
  'usableWindow',
  'model',
  'cost',
  'priceRates',
  'pricingCliffTokens',
  'cacheWriteMultiplier',
  'tokenEstimator',
  'workspaceLink',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): never {
  throw Error(`Invalid DSH Penro setting "${path}": ${message}`);
}

function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) invalid(path ? `${path}.${key}` : key, 'unknown option');
  }
}

function finiteNumber(
  value: unknown,
  path: string,
  options: { min?: number; above?: number; max?: number; integer?: boolean } = {},
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid(path, 'expected a finite number');
  if (options.integer && !Number.isSafeInteger(value)) invalid(path, 'expected a safe integer');
  if (value < (options.min ?? 0)) invalid(path, `must be at least ${options.min ?? 0}`);
  if (options.above !== undefined && value <= options.above) invalid(path, `must be greater than ${options.above}`);
  if (value > (options.max ?? Infinity)) invalid(path, `must be at most ${options.max ?? Infinity}`);
  return value;
}

function booleanValue(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') invalid(path, 'expected a boolean');
  return value;
}

function rentCostValue(value: unknown): DshRentCostConfig {
  if (!isRecord(value)) invalid('rentCost', 'expected an object');
  rejectUnknownKeys(value, RENT_KEYS, 'rentCost');
  const rent: DshRentCostConfig = {};
  for (const key of ['perSavedToken', 'perInputToken', 'perWindowToken', 'fixed'] as const) {
    if (value[key] !== undefined)
      rent[key] = finiteNumber(value[key], `rentCost.${key}`, { max: MAX_RENT_COEFFICIENT });
  }
  if (value.poolMultipliers !== undefined) {
    if (!isRecord(value.poolMultipliers)) invalid('rentCost.poolMultipliers', 'expected an object');
    rejectUnknownKeys(value.poolMultipliers, POOLS, 'rentCost.poolMultipliers');
    const multipliers: Partial<Record<DshPool, number>> = {};
    for (const pool of POOLS) {
      if (value.poolMultipliers[pool] !== undefined)
        multipliers[pool] = finiteNumber(value.poolMultipliers[pool], `rentCost.poolMultipliers.${pool}`, {
          max: MAX_RENT_COEFFICIENT,
        });
    }
    rent.poolMultipliers = multipliers;
  }
  return rent;
}

function estimatorValue(value: unknown): DshTokenEstimatorConfig {
  if (!isRecord(value)) invalid('tokenEstimator', 'expected an object such as { "kind": "characters" }');
  if (value.kind === 'default') {
    rejectUnknownKeys(value, ['kind'], 'tokenEstimator');
    return { kind: 'default' };
  }
  if (value.kind === 'characters') {
    rejectUnknownKeys(value, ['kind', 'charsPerToken', 'minimum'], 'tokenEstimator');
    const estimator: Extract<DshTokenEstimatorConfig, { kind: 'characters' }> = { kind: 'characters' };
    if (value.charsPerToken !== undefined)
      estimator.charsPerToken = finiteNumber(value.charsPerToken, 'tokenEstimator.charsPerToken', {
        above: 0,
        max: MAX_CHARS_PER_TOKEN,
      });
    if (value.minimum !== undefined)
      estimator.minimum = finiteNumber(value.minimum, 'tokenEstimator.minimum', { integer: true, max: Number.MAX_SAFE_INTEGER });
    return estimator;
  }
  return invalid('tokenEstimator.kind', 'expected "default" or "characters"');
}

function costValue(value: unknown): DshModelCost {
  if (!isRecord(value)) invalid('cost', 'expected { input, cacheRead, output, cacheWrite? }');
  rejectUnknownKeys(value, ['input', 'cacheRead', 'output', 'cacheWrite'], 'cost');
  const cost: DshModelCost = {
    input: finiteNumber(value.input, 'cost.input'),
    cacheRead: finiteNumber(value.cacheRead, 'cost.cacheRead'),
    output: finiteNumber(value.output, 'cost.output'),
  };
  if (value.cacheWrite !== undefined) cost.cacheWrite = finiteNumber(value.cacheWrite, 'cost.cacheWrite');
  if (!(cost.cacheRead > 0)) invalid('cost.cacheRead', 'must be positive, otherwise the rate card would be ignored');
  if (cost.input < cost.cacheRead) invalid('cost.input', 'must be at least cost.cacheRead');
  return cost;
}

function priceRatesValue(value: unknown): PriceRates {
  if (!Array.isArray(value) || value.length !== 3)
    invalid('priceRates', 'expected [uncachedInput, cacheRead, output] per million tokens');
  const rates = value.map((rate, index) => finiteNumber(rate, `priceRates[${index}]`)) as PriceRates;
  if (!(rates[1] > 0)) invalid('priceRates[1]', 'cache-read rate must be positive');
  if (rates[0] < rates[1]) invalid('priceRates[0]', 'uncached input rate must be at least the cache-read rate');
  return rates;
}

/**
 * Validate and canonicalize a DSH config value. Only own, known fields are
 * copied; plain JSON-compatible data is returned, so the result can be
 * persisted or hashed. Undefined and null both mean "no overrides".
 */
export function normalizeDshSettings(value: unknown): DshSettingsConfig {
  if (value === undefined || value === null) return {};
  if (!isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    if (!isRecord(value)) invalid('config', 'expected an object');
  }
  rejectUnknownKeys(value, TOP_KEYS, '');
  const config: DshSettingsConfig = {};
  if (value.offload !== undefined) config.offload = booleanValue(value.offload, 'offload');
  if (value.root !== undefined) {
    if (typeof value.root !== 'string' || value.root.length === 0 || value.root.length > 4096 || value.root.includes('\0'))
      invalid('root', 'expected a non-empty path string without NUL bytes');
    config.root = value.root;
  }
  if (value.preset !== undefined) {
    if (typeof value.preset !== 'string' || !(PRESETS as readonly string[]).includes(value.preset))
      invalid('preset', `expected one of ${PRESETS.join(', ')}`);
    config.preset = value.preset as DshPreset;
  }
  if (value.lightModel !== undefined) config.lightModel = booleanValue(value.lightModel, 'lightModel');
  if (value.conservatism !== undefined)
    config.conservatism = finiteNumber(value.conservatism, 'conservatism', { above: 0 });
  if (value.lambda !== undefined) config.lambda = finiteNumber(value.lambda, 'lambda', { above: 0 });
  if (config.conservatism !== undefined && config.lambda !== undefined && config.conservatism !== config.lambda)
    invalid('lambda', 'conflicts with conservatism; they are aliases and must match');
  if (value.activeWorkHysteresis !== undefined)
    config.activeWorkHysteresis = finiteNumber(value.activeWorkHysteresis, 'activeWorkHysteresis', { above: 0 });
  if (value.rentCost !== undefined) config.rentCost = rentCostValue(value.rentCost);
  if (value.fidelityContract !== undefined)
    config.fidelityContract = booleanValue(value.fidelityContract, 'fidelityContract');
  if (value.usableWindow !== undefined)
    config.usableWindow = finiteNumber(value.usableWindow, 'usableWindow', { above: 0, integer: true });
  if (value.model !== undefined) {
    if (typeof value.model !== 'string' || value.model.length === 0 || value.model.length > 512 || value.model.includes('\0'))
      invalid('model', 'expected a non-empty model ID string');
    config.model = value.model;
  }
  if (value.cost !== undefined) config.cost = costValue(value.cost);
  if (value.priceRates !== undefined) config.priceRates = priceRatesValue(value.priceRates);
  if (value.pricingCliffTokens !== undefined)
    config.pricingCliffTokens = finiteNumber(value.pricingCliffTokens, 'pricingCliffTokens', { above: 0, integer: true });
  if (value.cacheWriteMultiplier !== undefined)
    config.cacheWriteMultiplier = finiteNumber(value.cacheWriteMultiplier, 'cacheWriteMultiplier', { above: 0 });
  if (value.tokenEstimator !== undefined) config.tokenEstimator = estimatorValue(value.tokenEstimator);
  if (value.workspaceLink !== undefined) {
    if (value.workspaceLink !== false)
      invalid('workspaceLink', 'DSH always keeps archives private; workspaceLink cannot be enabled');
    config.workspaceLink = false;
  }
  return config;
}

/** Compile the declarative linear rent model into the host callback. */
export function compileRentCost(config: DshRentCostConfig): RentCost {
  const perSavedToken = config.perSavedToken ?? 1;
  const perInputToken = config.perInputToken ?? 0;
  const perWindowToken = config.perWindowToken ?? 0;
  const fixed = config.fixed ?? 0;
  const multipliers: Record<DshPool, number> = {
    done: config.poolMultipliers?.done ?? 1,
    active: config.poolMultipliers?.active ?? 1,
    fold: config.poolMultipliers?.fold ?? 1,
  };
  return ({ pool, inputTokens, savedTokens, usableWindow }) => {
    if (savedTokens <= 0) return 0;
    const rent =
      fixed +
      perSavedToken * savedTokens +
      perInputToken * inputTokens +
      perWindowToken * usableWindow;
    const value = multipliers[pool] * rent;
    return Number.isFinite(value) && value >= 0 ? value : 0;
  };
}

/** Compile the declarative token estimator into a bounded pure function. */
export function compileTokenEstimator(config: DshTokenEstimatorConfig): TokenEstimator | undefined {
  if (config.kind === 'default') return undefined;
  const charsPerToken = config.charsPerToken ?? 4;
  const minimum = config.minimum ?? 0;
  if (!Number.isFinite(charsPerToken) || charsPerToken <= 0 || charsPerToken > MAX_CHARS_PER_TOKEN)
    throw Error('Invalid DSH token estimator ratio');
  if (!Number.isSafeInteger(minimum) || minimum < 0) throw Error('Invalid DSH token estimator minimum');
  return (text) => Math.max(minimum, Math.ceil(text.length / charsPerToken));
}

/**
 * Turn a validated DSH config into HostOptions. `lightModel: true` expands to
 * `{ preset: 'latest', lambda: 2, fidelityContract: true }`; explicit fields
 * take precedence. `workspaceLink` is always false for DSH.
 */
export function resolveDshSettings(value?: unknown): ResolvedDshSettings {
  const config = normalizeDshSettings(value);
  const light = config.lightModel === true;
  const options: HostOptions = {
    preset: config.preset ?? (light ? lightModel.preset : undefined),
    workspaceLink: false,
  };
  if (config.conservatism !== undefined) options.conservatism = config.conservatism;
  if (config.lambda !== undefined) options.lambda = config.lambda;
  else if (light && config.conservatism === undefined) options.lambda = lightModel.lambda;
  if (config.activeWorkHysteresis !== undefined) options.activeWorkHysteresis = config.activeWorkHysteresis;
  if (config.rentCost !== undefined) options.rentCost = compileRentCost(config.rentCost);
  if (config.fidelityContract !== undefined) options.fidelityContract = config.fidelityContract;
  else if (light) options.fidelityContract = lightModel.fidelityContract;
  if (config.usableWindow !== undefined) options.usableWindow = config.usableWindow;
  if (config.model !== undefined) options.model = config.model;
  if (config.cost !== undefined) options.cost = { ...config.cost };
  if (config.priceRates !== undefined) options.priceRates = [...config.priceRates] as PriceRates;
  if (config.pricingCliffTokens !== undefined) options.pricingCliffTokens = config.pricingCliffTokens;
  if (config.cacheWriteMultiplier !== undefined) options.cacheWriteMultiplier = config.cacheWriteMultiplier;
  if (config.tokenEstimator !== undefined) {
    const estimator = compileTokenEstimator(config.tokenEstimator);
    if (estimator) options.tokenEstimator = estimator;
  }
  return {
    ...(config.root !== undefined ? { root: config.root } : {}),
    options,
    config,
  };
}

// ---------------------------------------------------------------------------
// Native Schemastery descriptor (dependency-free) for DSH Config inspection.
// ---------------------------------------------------------------------------

/** `Symbol.for('schemastery')`, the marker checked by Cordis/Schemastery/DSH. */
const SCHEMASTERY_MARK = Symbol.for('schemastery');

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
    validate(value: unknown): { value: DshSettingsConfig } | { issues: { message: string; path?: PropertyKey[] }[] };
  };
};

const desc = (description: string): DescriptorMeta => ({ description });

function stringField(description: string): Descriptor {
  return { type: 'string', meta: desc(description) };
}

function numberField(description: string, meta: DescriptorMeta = {}): Descriptor {
  return { type: 'number', meta: { description, ...meta } };
}

function booleanField(description: string): Descriptor {
  return { type: 'boolean', meta: desc(description) };
}

function constField(value: string | boolean | number, description: string): Descriptor {
  return { type: 'const', meta: desc(description), value };
}

function unionField(list: Descriptor[], description: string): Descriptor {
  return { type: 'union', meta: desc(description), list };
}

function objectField(dict: Record<string, Descriptor>, description: string): Descriptor {
  return { type: 'object', meta: desc(description), dict };
}

const RENT_DESCRIPTOR = objectField(
  {
    perSavedToken: numberField('Rent per saved token, in cached-token equivalents (default 1).', { min: 0, max: MAX_RENT_COEFFICIENT }),
    perInputToken: numberField('Extra rent per current input token (default 0).', { min: 0, max: MAX_RENT_COEFFICIENT }),
    perWindowToken: numberField('Extra rent per usable-window token (default 0).', { min: 0, max: MAX_RENT_COEFFICIENT }),
    fixed: numberField('Fixed rent per decision step (default 0).', { min: 0, max: MAX_RENT_COEFFICIENT }),
    poolMultipliers: objectField(
      {
        done: numberField('Multiplier for the completed-work pool (default 1).', { min: 0, max: MAX_RENT_COEFFICIENT }),
        active: numberField('Multiplier for the active-work pool (default 1).', { min: 0, max: MAX_RENT_COEFFICIENT }),
        fold: numberField('Multiplier for the summary-fold pool (default 1).', { min: 0, max: MAX_RENT_COEFFICIENT }),
      },
      'Per-pool multipliers for the linear rent model.',
    ),
  },
  'Optional linear rent model in cached-token equivalents per decision step. Replaces the default identity rent for latest and experimental; ignored by paper-v1.',
);

const ESTIMATOR_DESCRIPTOR = unionField(
  [
    objectField({ kind: constField('default', 'Use the built-in o200k_base visible-text estimator.') }, 'Built-in estimator.'),
    objectField(
      {
        kind: constField('characters', 'Fast local character-count estimator.'),
        charsPerToken: numberField('Characters per token (default 4).', { min: 0, max: MAX_CHARS_PER_TOKEN }),
        minimum: numberField('Minimum estimated tokens for any text (default 0).', { min: 0 }),
      },
      'Character-count estimator: max(minimum, ceil(text.length / charsPerToken)).',
    ),
  ],
  'Local visible-text token estimator. Local estimates only guide grouping and maps; provider usage still owns billing.',
);

const ROOT_DESCRIPTOR: Descriptor = objectField(
  {
    offload: booleanField('转存过长的工具输出，默认开启。'),
    root: stringField('本地私有档案位置，默认 DSH_HOME/penro-loop/ebea307。'),
    preset: unionField(
      PRESETS.map((preset) => constField(preset, `${preset} preset.`)),
      'Policy preset. paper-v1 is the frozen paper baseline; latest is the default; experimental opts into unvalidated changes.',
    ),
    lightModel: booleanField('Shorthand for preset latest, lambda 2 and fidelityContract true. Explicit fields win.'),
    conservatism: numberField('Positive economic action multiplier; alias of lambda (default 1).', { min: 0 }),
    lambda: numberField('Positive economic action multiplier; alias of conservatism (default 1).', { min: 0 }),
    activeWorkHysteresis: numberField('Positive multiplier for the first active-work trigger (default 2). Frozen presets ignore it.', { min: 0 }),
    rentCost: RENT_DESCRIPTOR,
    fidelityContract: booleanField('Append the five-line fidelity contract to system instructions (ignored by paper-v1).'),
    usableWindow: numberField('Override the Penro input budget in tokens. Leave unset to use the model window and DSH version defaults.', { min: 1, step: 1 }),
    model: stringField('Model ID used for built-in pricing and pricing cliffs.'),
    cost: objectField(
      {
        input: numberField('Uncached input rate per million tokens.', { min: 0 }),
        cacheRead: numberField('Cache-read rate per million tokens (must be positive).', { min: 0 }),
        output: numberField('Output rate per million tokens.', { min: 0 }),
        cacheWrite: numberField('Optional cache-write rate per million tokens.', { min: 0 }),
      },
      'Optional per-million token rate card. Takes precedence over built-in catalog prices.',
    ),
    priceRates: {
      type: 'array',
      meta: { description: 'Relative price weights [uncachedInput, cacheRead, output] per million tokens. Explicit weights take precedence over cost and catalog.', min: 3, max: 3 },
      inner: numberField('Price weight.'),
    },
    pricingCliffTokens: numberField('Prompt-token threshold where pricing steps up (default from the built-in catalog).', { min: 1, step: 1 }),
    cacheWriteMultiplier: numberField('Positive multiplier applied to uncached input rates for cache writes.', { min: 0 }),
    tokenEstimator: ESTIMATOR_DESCRIPTOR,
    workspaceLink: constField(false, 'Always false in DSH: archives remain private under DSH_HOME and are never linked into workspaces.'),
  },
  'Penro Loop context policy, pricing and local token estimator options.',
);

function hydrate(descriptor: Descriptor): Record<string | symbol, unknown> {
  const node: Record<string | symbol, unknown> = { type: descriptor.type, meta: { ...descriptor.meta } };
  if (descriptor.dict) {
    node.dict = Object.fromEntries(
      Object.entries(descriptor.dict).map(([key, child]) => [key, hydrate(child)]),
    );
  }
  if (descriptor.inner) node.inner = hydrate(descriptor.inner);
  if (descriptor.list) node.list = descriptor.list.map(hydrate);
  if (descriptor.value !== undefined) node.value = descriptor.value;
  node[SCHEMASTERY_MARK] = true;
  // Every node carries toJSON(): DSH settings rebuilds forms one node at a time.
  Object.defineProperty(node, 'toJSON', {
    enumerable: false,
    configurable: false,
    writable: false,
    value: () => JSON.parse(JSON.stringify(descriptor)) as Descriptor,
  });
  return node;
}

/**
 * Build the DSH `Config` schema. Each call returns a fresh object whose
 * validator is the same normalizer used by `resolveDshSettings`, so Cordis
 * receives canonical plain data. `validate` never throws: invalid input is
 * reported as Standard Schema issues.
 */
export function createDshConfigSchema(): DshConfigSchema {
  const schema = hydrate(ROOT_DESCRIPTOR) as Record<string | symbol, unknown>;
  const standard = {
    version: 1 as const,
    vendor: 'penro-loop' as const,
    validate(value: unknown) {
      try {
        return { value: normalizeDshSettings(value) };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const field = /^Invalid DSH Penro setting "([^"]+)"/.exec(message)?.[1];
        return {
          issues: [{ message, ...(field ? { path: field.split('.') } : {}) }],
        };
      }
    },
  };
  Object.defineProperty(schema, '~standard', { value: standard, enumerable: false, configurable: false });
  return schema as unknown as DshConfigSchema;
}
