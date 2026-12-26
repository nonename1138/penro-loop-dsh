/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeModelId, resolvePriceRates, resolvePricingCliff } from '../src/policy-types.ts';
import { PenroLoop } from '../src/spi.ts';
import { dashboard, buildDashboardSnapshot, type DisplayState } from '../integrations/dsh-dashboard.ts';
import { observeUsage } from '../integrations/dsh.ts';
import { session } from './session.ts';

test('window-qualified exact cards work without fuzzy rate matching or altered overrides', () => {
  for (const model of ['provider/DeepSeek-V4-Flash[128K]', 'DeepSeek-V4-Flash-20251017[1M]']) {
    assert.equal(normalizeModelId(model), 'deepseek-v4-flash');
    assert.deepEqual(resolvePriceRates(model), [.15, .003, .6]);
    assert.deepEqual(resolvePriceRates(model, [7, 1, 5], { input: 3, cacheRead: .5, output: 4 }), [7, 1, 5]);
    assert.deepEqual(resolvePriceRates(model, undefined, { input: 3, cacheRead: .5, output: 4 }), [3, .5, 4]);
  }
  assert.equal(resolvePricingCliff('google/gemini-2.5-pro-preview-05-06[1m]'), 200000);
  for (const model of ['strange-deepseek-flash[128k]', 'deepseek-v4-flash[128k]-trial',
    'deepseek-v4-flash[beta]', 'deepseek-v4-flash[0m]', 'deepseek-v4-flash[128k][1m]'])
    assert.deepEqual(resolvePriceRates(model), [10, 1, 50]);
});

test('partial cache receipts keep the known-input denominator and disclose coverage through the DSH bridge', t => {
  const core = new PenroLoop({ ...session(t), model: 'deepseek-v4-flash[128k]', preset: 'latest', workspaceLink: false });
  const state: DisplayState = { core, panel: true, frozen: false, usableWindow: 128000,
    model: 'deepseek-v4-flash[128k]', usage: { uncachedInput: 0, cachedInput: 0, cacheWrite: 0, output: 0, avoided: 0 },
    records: { compactions: [], offloads: [], recoveries: [] } };
  const row = () => buildDashboardSnapshot('one', dashboard(state), 1);
  assert.equal(row().cacheHitRate, undefined);
  assert.equal(row().cacheObservedRequests, 0);
  assert.equal(row().cacheObservedInput, 0);
  assert.ok(observeUsage(core, { inputTokens: 100, cacheReadTokens: 400, outputTokens: 10 }));
  assert.ok(observeUsage(core, { inputTokens: 500, outputTokens: 10 }));
  assert.equal(row().cacheHitRate, .8);
  assert.equal(row().requests, 2);
  assert.equal(row().cacheObservedRequests, 1);
  assert.equal(row().cacheObservedInput, 500);
  assert.equal(row().cost?.pricingSource, 'reference');
  assert.equal(core.status().lambda, 1);
  assert.ok(observeUsage(core, { inputTokens: 500, cacheReadTokens: 0, outputTokens: 10 }));
  assert.equal(row().cacheHitRate, .4);
  assert.equal(row().cacheObservedRequests, 2);
  assert.equal(row().cacheObservedInput, 1000);
  assert.equal(row().requests, 3);
  core.updateModel({ model: 'another-model' });
  assert.equal(core.status().cacheObservedRequests, 2);
  assert.equal(core.status().cacheObservedInput, 1000);
  core.setPreset('paper-v1');
  assert.equal(core.status().cacheObservedRequests, 2);
});

test('unreported input is unknown, not a 0% cache hit, but explicitly reported zero hits mean 0%', t => {
  const core = new PenroLoop({ ...session(t), workspaceLink: false });
  core.recordUsage({ input: 64, output: 2 });
  assert.equal(core.status().cacheHitRate, undefined);
  assert.equal(core.status().cacheObservedRequests, 0);
  core.recordUsage({ input: 0, cached: 0, output: 1 });
  assert.equal(core.status().cacheObservedRequests, 1);
  assert.equal(core.status().cacheObservedInput, 0);
  assert.equal(core.status().cacheHitRate, undefined);
  assert.throws(() => core.recordUsage({ input: 8, cached: 9, output: 0 }));
  assert.equal(core.status().requests, 2);
  core.recordUsage({ input: 16, cached: 0, output: 0 });
  assert.equal(core.status().cacheObservedRequests, 2);
  assert.equal(core.status().cacheObservedInput, 16);
  assert.equal(core.status().cacheHitRate, 0);
});
