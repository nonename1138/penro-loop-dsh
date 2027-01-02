type Schema = Record<string, unknown>;
export declare const dshToolParameters: {
    properties: {
        action: {
            type: string;
            enum: string[];
        };
        id: {
            oneOf: Schema[];
            description: string;
        };
        offset: {
            oneOf: Schema[];
            description: string;
        };
        preset: {
            oneOf: Schema[];
            description: string;
        };
        panel: {
            oneOf: Schema[];
            description: string;
        };
    };
    type: string;
    required: string[];
    additionalProperties: boolean;
};
export {};
