import type { UnifiedExpectedValueEngine } from './engine.ts';
export interface ToolOutput {
    toolName: string;
    text: string;
    path?: string;
    command?: string;
    isError?: boolean;
}
export declare function offload(engine: UnifiedExpectedValueEngine, root: string, prefix: string, workspace: string, event: ToolOutput): {
    preview: string;
    file: string;
    savedTokens: number;
} | undefined;
