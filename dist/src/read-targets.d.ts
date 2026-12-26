import type { Message } from './messages.ts';
export declare function failedCalls(messages: readonly Message[]): Set<string>;
export declare function isDirectRead(tool: string): boolean;
export declare function readTargets(tool: string, raw: string, root?: string): string[];
