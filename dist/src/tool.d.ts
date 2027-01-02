export declare const nullable: (inner: Record<string, unknown>, description?: string) => {
    description?: string | undefined;
    anyOf: Record<string, unknown>[];
};
/** Strict providers may fill the unused direction with null (or an empty array). */
export declare function isEmptyDirectionalField(value: unknown): boolean;
export declare const tool: {
    description: string;
    schema: {
        type: string;
        properties: Record<string, unknown>;
        required: string[];
        additionalProperties: boolean;
    };
};
