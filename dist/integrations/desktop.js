// Root entry for DSH Desktop. Keep the upstream library's named exports available.
export * from "../src/index.js";
export { name, inject } from "./dsh.js";
import { createDshPlugin } from "./dsh.js";
import { createDshConfigSchema, resolveDshSettings } from "./dsh-settings.js";
export const Config = createDshConfigSchema();
export function apply(ctx, raw = {}) {
    const { root, options, config } = resolveDshSettings(raw);
    createDshPlugin({ ...options, storageRoot: root ?? 'penro-loop/ebea307',
        offload: config.offload, dashboardSettings: config, keepHostRunning: true }).apply(ctx);
}
