import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetRouteForStep, modelSettingsFor } from '../integrations/dsh-budget.ts';

const route = { provider: 'one', model: 'shared' };
const current = { ...route, contextWindow: 131072 };
const session = {
  requestContext: () => current,
  requestHeader: () => ({ config: { ...route, maxTokens: 16000 } }),
};
const policy = { auto: true, thresholdRatio: .9, headroomTokens: 32768, modelPolicies: [] };
const host = (config: object) => ({
  get: (key: string) => key === 'compaction' ? { config } : undefined,
});

test('DSH honors global pressure, exact provider/model overrides and policy reloads independently of pricing', () => {
  let config: object = { ...policy, thresholdRatio: .6 };
  const ctx = { get: (name: string) => name === 'compaction' ? { config } : undefined };
  const settings = () => modelSettingsFor(ctx, session, undefined, { model: 'price-alias' }, true);
  assert.equal(settings().model, 'price-alias');
  assert.equal(settings().usableWindow, 78643);
  config = { ...policy, headroomTokens: 40000, modelPolicies: [
    { ...route, provider: 'two', thresholdRatio: .5 },
    { ...route, model: 'other', thresholdRatio: .5 },
    { ...route, headroomTokens: 50000 },
  ] };
  assert.equal(settings().usableWindow, 81072);
  config = { ...policy, thresholdRatio: .6, modelPolicies: [{ ...route, headroomTokens: 40000 }] };
  assert.equal(settings().usableWindow, 78643);
  config = { ...policy, headroomTokens: 50000, modelPolicies: [{ ...route, thresholdRatio: 1 }] };
  assert.equal(settings().usableWindow, 81072);
});

test('explicit overrides and legacy defaults take precedence over the optional current service', () => {
  const ctx = host({ ...policy, thresholdRatio: .4 });
  assert.equal(modelSettingsFor(ctx, session, undefined, { usableWindow: 70000 }, true).usableWindow, 70000);
  assert.equal(modelSettingsFor(ctx, session, undefined, { reserveTokens: 8192 }, true).usableWindow, 57344);
  assert.equal(modelSettingsFor(ctx, session, undefined, {}, false).usableWindow, 49536);
  assert.equal(modelSettingsFor(ctx, {}, undefined, {}, true).usableWindow, 112000);
  for (const unavailable of [ {}, { get() { throw Error(); } }, host({}),
    host({ ...policy, auto: 'false', thresholdRatio: .4 }),
    host({ ...policy, auto: false, thresholdRatio: .4 }), host({ ...policy, thresholdRatio: Infinity }),
    host({ ...policy, headroomTokens: -1 }), host({ ...policy, headroomTokens: 0, thresholdRatio: 2 }),
  ]) assert.equal(modelSettingsFor(unavailable, session, undefined, {}, true).usableWindow, 98304);
});

test('a provider switch uses destination capacity and policy before the host persists request/context', async () => {
  const other = { ...route, provider: 'two' };
  const config = { ...policy, modelPolicies: [{ ...other, thresholdRatio: .6, headroomTokens: 8000 }] };
  const { signal } = new AbortController();
  let lookups = 0;
  const llm = { async resolveModelInfo(provider: string, id: string, abort: AbortSignal) {
    lookups++;
    assert.deepEqual({ provider, model: id }, other);
    assert.equal(abort, signal);
    return { provider, id, context: { contextWindow: 64000 } };
  } };
  const ctx = { get: (name: string) => name === 'llm' ? llm : host(config).get(name) };
  const selected = await budgetRouteForStep(ctx, session, other, signal, {});
  assert.equal(modelSettingsFor(ctx, session, undefined, {}, true, selected).usableWindow, 38400);
  const first = await budgetRouteForStep(ctx, {}, other, signal, {});
  assert.equal(modelSettingsFor(ctx, {}, undefined, {}, true, first).usableWindow, 38400);
  const same = await budgetRouteForStep(ctx, session, route, signal, {});
  assert.equal(modelSettingsFor(ctx, session, undefined, {}, true, same).usableWindow, 98304);
  await budgetRouteForStep(ctx, session, other, signal, { usableWindow: 33000 });
  await budgetRouteForStep(ctx, session, other, AbortSignal.abort(), {});
  assert.equal(lookups, 2);
});

test('unavailable switched capacity never borrows the previous window or prevents the request', async () => {
  const other = { ...route, model: 'narrow' };
  for (const resolveModelInfo of [undefined, async () => { throw Error(); },
    async () => ({ provider: route.provider, id: route.model, context: { contextWindow: 128000 } }),
  ]) {
    const ctx = { get: () => ({ resolveModelInfo }) };
    const selected = await budgetRouteForStep(ctx, session, other, undefined, {});
    const settings = modelSettingsFor(ctx, session, undefined, {}, true, selected);
    assert.equal(settings.model, other.model);
    assert.equal(settings.usableWindow, 112000);
  }
});
