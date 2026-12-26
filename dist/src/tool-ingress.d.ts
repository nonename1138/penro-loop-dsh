type PreviewDetails = {
    preview: string;
    contentPreview: string;
};
export declare function buildBashIngressPreview(fullText: string, relPath: string, totalTokens: number): string;
type ToolOutput = {
    format: 'txt';
} | {
    format: 'json';
    value: unknown;
} | {
    format: 'jsonl';
    lines: string[];
    first: object;
};
export declare function classifyToolOutput(fullText: string, formatHint?: string): ToolOutput;
export declare function buildToolIngressPreviewDetails(fullText: string, relPath: string, totalTokens: number, formatHint?: string | ToolOutput): PreviewDetails;
export declare function buildToolIngressPreview(fullText: string, relPath: string, totalTokens: number, formatHint?: string | ToolOutput): string;
export {};
