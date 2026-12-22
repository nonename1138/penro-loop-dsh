// Root entry for DSH Desktop. Keep the upstream library's named exports available.
export * from '../src/index.ts';
export { name, inject } from './dsh.ts';
import { createDshPlugin } from './dsh.ts';
import { createDshConfigSchema, resolveDshSettings } from './dsh-settings.ts';

export const Config = createDshConfigSchema();
export function apply(ctx: Record<string, any>, raw: unknown = {}) {
  const { root, options, config } = resolveDshSettings(raw);
  createDshPlugin({ ...options, storageRoot: root ?? 'penro-loop/ebea307',
    offload: config.offload, dashboardSettings: config, keepHostRunning: true }).apply(ctx);
}
