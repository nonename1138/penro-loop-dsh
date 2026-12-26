import { type DshSettingsConfig } from './dsh-settings.ts';
export declare function patchSettings(current: Record<string, unknown>, patch: unknown): {
    [x: string]: unknown;
};
export declare const settingsInvocations: {
    id: string;
    service: string;
    namespace: string;
    method: string;
    invocation: {
        kind: string;
    };
    result: {
        mode: string;
        typeSymbol: string;
        create: () => {
            parse: (v: unknown) => unknown;
        };
    };
    parameters: {
        name: string;
        wire: string;
        source: string;
        codec: {
            mode: string;
            typeSymbol: string;
            create: () => {
                parse: (v: unknown) => unknown;
            };
        };
    }[];
}[];
export declare function providePreferences(scope: Record<string, any>, ctx: Record<string, any>, config: DshSettingsConfig): void;
