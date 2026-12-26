import { normalizeDshSettings } from "./dsh-settings.js";
const editable = new Set(['preset', 'lightModel', 'fidelityContract', 'lambda', 'activeWorkHysteresis',
    'usableWindow', 'offload', 'priceRates']);
export function patchSettings(current, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch))
        throw Error('设置内容无效');
    const next = { ...current };
    for (const [key, value] of Object.entries(patch)) {
        if (!editable.has(key) || value === undefined)
            throw Error('不可更改此设置');
        if (key === 'lambda')
            delete next.conservatism;
        if (value === null)
            delete next[key];
        else
            next[key] = value;
    }
    normalizeDshSettings(next);
    return next;
}
const serviceKey = 'penroSettings';
const codec = (name) => ({ mode: 'strict', typeSymbol: `penro-loop#settings/${name}`,
    create: () => ({ parse: (v) => v }) });
export const settingsInvocations = ['get', 'save'].map(method => ({
    id: `penro-loop#${serviceKey}/${method}`, service: serviceKey, namespace: serviceKey, method,
    invocation: { kind: 'direct' }, result: codec('Result'),
    parameters: method === 'get' ? [] : [{ name: 'patch', wire: 'patch', source: 'json', codec: codec('Patch') }],
}));
export function providePreferences(scope, ctx, config) {
    const service = {
        get() {
            const settings = { ...config, lambda: config.lambda ?? config.conservatism };
            return Object.fromEntries(Object.entries(settings).filter(([key, v]) => editable.has(key) && v !== undefined));
        },
        async save(patch) {
            try {
                const editor = ctx.get('configEditor');
                const entry = ctx.fiber?.entry;
                if (!editor || !entry)
                    throw Error('当前环境无法写入插件设置');
                await editor.edit(entry, (current) => patchSettings(current, patch));
                return { ok: true };
            }
            catch (error) {
                return { ok: false, message: error instanceof Error ? error.message : '保存设置失败' };
            }
        },
    };
    Object.defineProperty(service, 'typertRemote', { value: Object.freeze({ service, serviceKey, namespace: serviceKey }) });
    scope.provide(serviceKey, service);
}
