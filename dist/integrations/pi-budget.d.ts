export declare function piAgentDirectory(explicit?: string, env?: string | undefined): string;
type Model = {
    id?: string;
    provider?: string;
};
export declare function createPiBudgetResolver(agentDir: string): {
    reload(): void;
    usable(window: number, options: {
        usableWindow?: number;
        reserveTokens?: number;
    }, pi: {
        getSettings?: () => unknown;
    }, cwd?: string, model?: Model): number;
};
export {};
