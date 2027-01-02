import type { DshOptions } from './dsh.ts';

type Host = Record<string, any>;
export interface DshBudgetRoute {
  provider: string;
  model: string;
  contextWindow?: number;
}

function optional<T>(read: () => T): T | undefined {
  try { return read(); } catch { return undefined; }
}

// requestContext describes the last prepared request. At pre-step a route change
// precedes its request/context event, so never pair a new route with the old capacity.
export async function budgetRouteForStep(
  ctx: Host, session: Host, selection: Host | undefined, signal: AbortSignal | undefined, options: DshOptions,
): Promise<DshBudgetRoute | string | undefined> {
  const { provider, model } = selection ?? {};
  if (typeof model !== 'string' || !model) return;
  if (typeof provider !== 'string' || !provider) return model;
  const current = optional(() => session.requestContext?.());
  const route = { provider, model };
  if (options.usableWindow != null || signal?.aborted ||
      (current?.provider === provider && current?.model === model)) return route;
  try {
    const info = await ctx.get?.('llm')?.resolveModelInfo?.(provider, model, signal);
    if (info?.provider === provider && info.id === model)
      return { ...route, contextWindow: info.context?.contextWindow };
  } catch { /* A missing adapter or lookup failure must not block the host request. */ }
  return route;
}

// Only the basic engine publishes this resolved configuration. Read it through
// the optional service on each calculation so a service reload cannot leave stale policy.
function pressureBudget(ctx: Host, provider: unknown, model: unknown, window: number): number {
  const defaults = Math.floor(Math.min(window * .9, window - 32768));
  return optional(() => {
    const config = ctx.get?.('compaction')?.config;
    if (config?.auto !== true || !Array.isArray(config.modelPolicies)) return defaults;
    const override = typeof provider === 'string' && typeof model === 'string'
      ? config.modelPolicies.find((p: Host) => p?.provider === provider && p.model === model)
      : undefined;
    const ratio = override?.thresholdRatio ?? config.thresholdRatio;
    const headroom = override?.headroomTokens ?? config.headroomTokens;
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1 ||
        !Number.isSafeInteger(headroom) || headroom < 0) return defaults;
    return Math.floor(Math.min(window * ratio, window - headroom));
  }) ?? defaults;
}

export function modelSettingsFor(
  ctx: Host, session: Host, agent: Host | undefined, options: DshOptions,
  useHeadroomDefaults: boolean, selectedModel?: string | DshBudgetRoute,
) {
  const current = optional(() => session?.requestContext?.());
  const header = optional(() => session?.requestHeader?.());
  const route: Partial<DshBudgetRoute> | undefined = typeof selectedModel === 'string'
    ? { model: selectedModel } : selectedModel;
  const target = route?.model ?? current?.model ?? header?.config?.model ?? agent?.options?.model;
  const provider = route?.provider ?? current?.provider ?? header?.config?.provider ?? agent?.options?.provider;
  // The optional Penro model override selects pricing, not the actual DSH pressure policy.
  const model = options.model ?? target;
  const switched = route && (target !== current?.model || provider !== current?.provider);
  const raw = route?.contextWindow ?? (switched ? undefined : current?.contextWindow);
  const window = Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
  const maxTokens = switched && header?.adapterDefaults?.maxTokens ? undefined : header?.config?.maxTokens;
  const reserve = options.reserveTokens ?? maxTokens ?? Math.min(16000, Math.floor(window / 2));
  const available = window > reserve ? window - reserve : 112000;
  const automatic = useHeadroomDefaults && options.reserveTokens == null && options.usableWindow == null && window
    ? pressureBudget(ctx, provider, target, window)
    : Math.floor(Math.min(window * .8, available - 65536));
  const usableWindow = options.usableWindow ?? (automatic > 0 ? automatic : available);
  return { model: typeof model === 'string' ? model : undefined, cost: options.cost, usableWindow };
}
