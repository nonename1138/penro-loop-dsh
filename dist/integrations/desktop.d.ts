export * from '../src/index.ts';
export { name, inject } from './dsh.ts';
export declare const Config: import("./dsh-settings.ts").DshConfigSchema;
export declare function apply(ctx: Record<string, any>, raw?: unknown): void;
