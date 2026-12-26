/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createPiBudgetResolver, piAgentDirectory } from '../integrations/pi-budget.ts';
import { createPiExtension } from '../integrations/pi.ts';
import type { PenroLoop } from '../src/spi.ts';
import { session } from './session.ts';

test('Pi capacity: explicit window > explicit reserve > current model > host > unchanged personal fallback', () => {
  const budget = createPiBudgetResolver('irrelevant');
  const host = { getSettings: () => ({ compaction: { reserveTokens: 23000, modelOverrides: {
    'example/long': { reserveTokens: 40000 }, 'example/zero': { reserveTokens: 0 },
    'example/bad': { reserveTokens: -1 },
  } } }) };
  const model = (id: string) => ({ id, provider: 'example' });
  assert.equal(budget.usable(128000, { usableWindow: 333 }, host, undefined, model('long')), 333);
  assert.equal(budget.usable(128000, { reserveTokens: 300 }, host, undefined, model('long')), 127700);
  assert.equal(budget.usable(128000, {}, host, undefined, model('long')), 88000);
  assert.equal(budget.usable(128000, {}, host, undefined, model('zero')), 128000);
  assert.equal(budget.usable(128000, {}, host, undefined, model('bad')), 105000);
  assert.equal(budget.usable(128000, {}, {getSettings: () => ({ compaction: { enabled: false, reserveTokens: 0 } })}), 112000);
  assert.equal(budget.usable(1, {}, {getSettings: () => ({ compaction: { reserveTokens: 99 } })}), 1);
  assert.equal(budget.usable(2048, { reserveTokens: 2048 }, host), 1);
  assert.throws(() => budget.usable(2048, { reserveTokens: NaN }, host), /Invalid Pi reserveTokens/);
});

test('Pi disk settings: bounded fallback, fieldwise global/project overlay and explicit reload', t => {
  const o = session(t);
  const agent = join(o.workspace, 'agent'), project = join(o.workspace, '.pi');
  mkdirSync(agent); mkdirSync(project);
  const file = (dir: string) => join(dir, 'settings.json');
  const save = (dir: string, compaction: unknown) => writeFileSync(file(dir), JSON.stringify({ compaction }));
  save(agent, {reserveTokens: 23000, modelOverrides: {'example/long': {reserveTokens: 41000}}});
  save(project, {reserveTokens: 17000, modelOverrides: {'example/long': {keepRecentTokens: 11000}}});
  const budget = createPiBudgetResolver(agent), model = { provider: 'example', id: 'long' };
  const fallbackHost = {getSettings: () => { throw Error('unsupported'); }};
  const get = (id: string) => budget.usable(128000, {}, fallbackHost, o.workspace, { ...model, id });
  assert.equal(get('long'), 87000);
  assert.equal(get('other'), 111000);
  save(project, {modelOverrides: {'example/long': {reserveTokens: 36000}}});
  assert.equal(get('long'), 87000); // avoid rereading on every hook
  budget.reload(); assert.equal(get('long'), 92000);
  writeFileSync(file(project), '{'); budget.reload();
  assert.equal(get('long'), 87000);
  writeFileSync(file(agent), ' '.repeat(65537)); budget.reload();
  assert.equal(get('long'), 112000);
});

test('Pi model_select uses the announced model immediately; switching sessions never mutates a stale core', t => {
  const o = session(t);
  const hooks: Record<string, Function> = {};
  let core: PenroLoop | undefined;
  let id = 'one';
  const ctx = {cwd:o.workspace, sessionManager:{getSessionId:() => id}, model:{provider:'example',id:'a',contextWindow:128000}};
  createPiExtension({ agentDir:o.workspace,onCore: c => {core = c;} })({
    on:(n:string, fn:Function) => hooks[n]=fn, registerTool:()=>{},
    getSettings:() => ({compaction:{reserveTokens:19000,modelOverrides:{'example/b':{reserveTokens:20000}}}}),
  });
  const next = {model:{provider:'example',id:'b',contextWindow:200000}};
  hooks.model_select(next, ctx);
  assert.equal(core,undefined);
  hooks.session_start({},ctx);
  const current = core as unknown as PenroLoop;
  assert.equal(current['options'].usableWindow,109000);
  hooks.model_select(next,ctx);
  assert.equal(current['options'].usableWindow,180000);
  id = 'different'; hooks.model_select({model:{contextWindow:32000}},ctx);
  assert.equal(current['options'].usableWindow,180000);
});

test('Pi agent directory respects explicit selection, expands home, ignores blank values', () => {
  assert.equal(piAgentDirectory(' chosen ', 'other'), 'chosen');
  assert.equal(piAgentDirectory('   ', '~/profile'), join(homedir(), 'profile'));
  assert.equal(piAgentDirectory('~', 'other'), homedir());
  assert.equal(piAgentDirectory(undefined, '  '), join(homedir(), '.pi', 'agent'));
});
