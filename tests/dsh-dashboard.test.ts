import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { PenroLoop } from '../src/spi.ts';
import { session } from './session.ts';
import {
  DASHBOARD_DESCRIPTORS, DASHBOARD_SERVICE, DASHBOARD_TEXT_LIMIT,
  browse, buildDashboardSnapshot, dashboard, parseDashboardBrowse, parseDashboardControl,
  readOutput, recover, registerDashboard,
  type DashboardAdapter, type DashboardBrowseResult, type DashboardControl, type DashboardSnapshot,
  type DashboardGroupDetail, type DashboardOffloadDetail, type DisplayState,
} from '../integrations/dsh-dashboard.ts';

function fixture(t: TestContext) {
  const context = { ...session(t), tokenEstimator: (s: string) => s.length };
  const core = new PenroLoop(context);
  const state: DisplayState = {
    core, panel: true, frozen: false, usableWindow: 100_000,
    usage: { uncachedInput: 0, cachedInput: 0, cacheWrite: 0, output: 0, avoided: 0 },
    records: { compactions: [], recoveries: [], offloads: [] },
  };
  return { core, context, state, dir: join(core.archive, 'tool-out') };
}

function checked<K extends Exclude<DashboardBrowseResult, { ok: false }>['kind']>(result: DashboardBrowseResult, kind: K) {
  assert.ok(result.ok && result.kind === kind);
  return result as Extract<DashboardBrowseResult, { kind: K }>;
}

test('dashboard uses real engine totals, disjoint DSH usage and labeled rate estimates', t => {
  const { state, core } = fixture(t);
  core.recordUsage({ input: 1000, cached: 700, output: 450 });
  core.recordUsage({ input: 600, cached: 100, output: 50 });
  core.nativeCompacted();
  const saved = core.maybeOffloadToolOutput({ toolName: 'bash', text: 'large\n'.repeat(10000) })!;
  assert.ok(saved);
  state.records.offloads.push({ id: 't01.txt', savedTokens: saved.savedTokens });
  state.usage = { uncachedInput: 550, cachedInput: 800, cacheWrite: 250, output: 500, avoided: 2000 };
  state.panel = false;
  state.pending = true;
  state.problem = 'incomplete';
  state.frozen = true;
  const data = dashboard(state, { priceRates: [10, 2, 20], cacheWriteMultiplier: 1.5 });
  const row = buildDashboardSnapshot('one', data, 1);
  assert.equal(row.panelVisible, false);
  assert.equal(row.frozen, true);
  assert.equal(row.pending, true);
  assert.equal(row.problem, 'incomplete');
  assert.equal(row.requests, 2);
  assert.equal(row.input, 600);
  assert.equal(row.peakInput, 1000);
  assert.equal(row.cacheHitRate, 0.5);
  assert.equal(row.offloadSavedTokens, saved.savedTokens);
  assert.equal(row.savedTokens, saved.savedTokens);
  assert.equal(row.counters?.nativeCompactions, 1);
  assert.equal(row.counters?.offloads, 1);
  assert.equal(row.cost?.reported, false);
  assert.equal(row.cost?.pricingSource, 'custom');
  assert.equal(row.cost?.actualUsd, (550 * 10 + 800 * 2 + 250 * 15 + 500 * 20) / 1e6);
  assert.equal(row.cost?.savedUsd, 0.004);
  assert.match(row.cost!.note!, /自定义费率/);
  state.usage.estimatedUsd = 0.3;
  state.usage.savedUsd = 0.2;
  core.setPreset('paper-v1');
  state.model = 'unknown-model';
  const unknown = buildDashboardSnapshot('one', dashboard(state), 2);
  assert.deepEqual(Object.keys(unknown.cost!).sort(), ['note', 'usage']);
  assert.equal(unknown.cost?.usage?.output, 500);
  const configured = dashboard(state, { cost: { input: 10, cacheRead: 1, output: 50 } });
  assert.equal(configured.cost?.pricingSource, 'model');
  assert.equal(configured.cost?.actualUsd, 0.3);
  state.model = 'openai/gpt-5.4';
  const next = dashboard(state, { activeWorkHysteresis: 4 });
  assert.equal(next.cost?.pricingSource, 'reference');
  assert.equal(next.cost?.baselineUsd, 0.5);
  assert.equal(next.policy?.hysteresis, 2);
  assert.match(next.cost!.note!, /参考费率/);
  row.records!.offloads![0].id = 'changed';
  assert.equal(state.records.offloads[0].id, 't01.txt');
  assert.throws(() => buildDashboardSnapshot('other', { ...row }, 1), /another Session/);
});

test('nested folds retain searchable original groups, paged versions and source links after reopening', t => {
  const { core, context, state } = fixture(t);
  const raw = Array.from({ length: 58 }, (_, i) => ({
    id: String(i), role: 'assistant', content: `日志 #${i} ${i % 3 === 0 ? 'NEEDLE' : 'other'}\n` + 'row '.repeat(200),
  }));
  const initial = core.sync(raw);
  const first = core.replace([{ start_id: initial[0].id, end_id: initial[2].id, text: 'step one' }]);
  const second = core.replace([{ start_id: first.messages[0].id, end_id: initial[53].id, text: 'step two' }]);
  const id = second.messages[0].id;
  const live = state.core = new PenroLoop(context);
  const page = checked(browse(live, { kind: 'groups', limit: 2 }), 'groups');
  assert.equal(page.items[0].id, id);
  assert.equal(page.items.length, 2);
  assert.equal(page.nextCursor, '2');
  const old = checked(browse(live, { kind: 'versions', limit: 1 }), 'versions');
  assert.equal(old.items[0].commit, second.commit);
  assert.equal(checked(browse(live, { kind: 'versions', cursor: old.nextCursor }), 'versions').items[0].commit, first.commit);
  assert.equal(checked(browse(live, { kind: 'versions', query: first.commit }), 'versions').items.length, 1);
  const one = checked(browse(live, { kind: 'version', commit: first.commit, limit: 50 }), 'version');
  assert.equal(one.items.length, 50);
  const rest = checked(browse(live, { kind: 'version', commit: first.commit, cursor: one.nextCursor }), 'version');
  assert.equal(rest.items.length + one.items.length, first.messages.length);
  const former = checked(browse(live, { kind: 'group', id: one.items[0].id, commit: first.commit }), 'group');
  assert.match(former.group.text, /^step one/);
  assert.throws(() => browse(live, { kind: 'group', id, commit: first.commit }), /Unknown group/);
  assert.throws(() => browse(live, { kind: 'version', commit: 'v999999' }), /Unknown saved version/);
  const details = checked(browse(live, { kind: 'group', id }), 'group').group;
  assert.equal(details.sources.length, 50);
  const tail = checked(browse(live, { kind: 'group', id, sourceOffset: details.nextSourceOffset }), 'group').group;
  assert.equal(tail.nextSourceOffset, undefined);
  assert.deepEqual([...details.sources, ...tail.sources].map(x => x.id), initial.slice(0, 54).map(x => x.id));
  const hits = new Set<string>();
  let cursor: string | undefined;
  do {
    const hitsPage = checked(browse(live, { kind: 'groups', query: 'needle', limit: 3, cursor }), 'groups');
    for (const item of hitsPage.items) if (item.id.startsWith('r')) hits.add(item.id);
    cursor = hitsPage.nextCursor;
  } while (cursor);
  assert.deepEqual([...hits], initial.filter((_, i) => i % 3 === 0).map(x => x.id));
  assert.equal(live.status().archive_miss_count, 0);
  assert.deepEqual(JSON.parse(recover(state, id)), raw.slice(0, 54));
  assert.equal(live.status().archive_miss_count, 1);
  assert.equal(state.records.recoveries[0].id, id);
  assert.throws(() => recover(state, '../wrong'));
  assert.equal(live.status().archive_miss_count, 1);
});

test('group and offload pages preserve UTF-16 boundaries, search spans UTF-8 chunks', t => {
  const { core, dir } = fixture(t);
  const text = 'x'.repeat(DASHBOARD_TEXT_LIMIT - 1) + '🚀\n' + '猫'.repeat(20_000) + 'end';
  const [node] = core.sync([{ id: 'a', role: 'user', content: [{ type: 'text', text }] }]);
  writeFileSync(join(dir, 't01.txt'), text);
  writeFileSync(join(dir, 't02.jsonl'), 'a'.repeat(65533) + '🚀AbCd');
  writeFileSync(join(dir, 't03.json'), '{"b":"🚀ABcd"}');
  for (const kind of ['group', 'offload'] as const) {
    let offset: number | undefined = 0, result = '';
    do {
      const page: DashboardGroupDetail | DashboardOffloadDetail = kind === 'group'
        ? checked(browse(core, { kind, id: node.id, offset }), kind).group
        : checked(browse(core, { kind, id: 't01.txt', offset }), kind).offload;
      const segment: string = 'content' in page ? page.content : page.text;
      assert.equal(page.offset, result.length);
      assert.ok(segment.length <= DASHBOARD_TEXT_LIMIT);
      assert.equal(Buffer.from(segment, 'utf8').toString('utf8'), segment);
      result += segment;
      offset = page.nextOffset;
    } while (offset !== undefined);
    assert.equal(result, text);
  }
  const page = checked(browse(core, { kind: 'offloads', limit: 1, query: '🚀abcd' }), 'offloads');
  assert.equal(page.items[0].id, 't02.jsonl');
  const more = checked(browse(core, { kind: 'offloads', query: '🚀abcd', cursor: page.nextCursor }), 'offloads');
  assert.equal(more.items[0].id, 't03.json');
  assert.equal(readOutput(core, 't01.txt'), text);
  assert.equal(readFileSync(join(dir, 't01.txt'), 'utf8'), text);
});

test('private archive excludes symlinks, aliases, inherited placeholders, unrelated and sibling files', t => {
  const { core, context, dir } = fixture(t);
  const other = join(context.workspace, 'private');
  mkdirSync(other);
  const secret = join(other, 't99.txt');
  writeFileSync(secret, 'outside');
  linkSync(secret, join(dir, 't02.txt'));
  mkdirSync(join(dir, 't03.txt'));
  symlinkSync(other, join(dir, 't04.txt'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(join(dir, 't05.exe'), 'other');
  writeFileSync(join(dir, 't01.txt'), 'allowed');
  for (const id of ['t02.txt', 't03.txt', 't04.txt', 't05.exe', 't99.txt', '../t99.txt', 't01.txt:stream', secret])
    assert.throws(() => readOutput(core, id));
  assert.deepEqual(checked(browse(core, { kind: 'offloads' }), 'offloads').items.map(r => r.id), ['t01.txt']);
});

test('a fork reads the selected version and cannot follow a guess to a later parent group or tool output', t => {
  const { core, dir } = fixture(t);
  const messages = [{ role: 'assistant', id: 'a', content: 'common data '.repeat(500) }];
  const [original] = core.sync(messages);
  const saved = core.replace([{ start_id: original.id, text: 'saved' }]);
  const newer = core.sync([...messages, { role: 'assistant', id: 'b', content: 'parent only '.repeat(500) }]).at(-1)!;
  const later = core.replace([{ start_id: newer.id, text: 'later' }]);
  writeFileSync(join(dir, 't02.txt'), 'parent private');
  const child = core.fork({ ...session(t), session: 'child', point: { commit: saved.commit } });
  const page = checked(browse(child, { kind: 'group', id: saved.messages[0].id }), 'group');
  assert.equal(page.group.sources[0].id, original.id);
  assert.throws(() => browse(child, { kind: 'group', id: newer.id }), /Unknown group/);
  assert.throws(() => browse(child, { kind: 'version', commit: later.commit }), /Unknown saved version/);
  assert.throws(() => readOutput(child, 't02.txt'), /Unknown offload/);
  assert.equal(checked(browse(child, { kind: 'groups', query: 'parent only' }), 'groups').items.length, 0);
});

test('wire parsers only accept valid session controls and bounded list, query and paging fields', () => {
  const valid: DashboardControl[] = [
    { action: 'set-frozen', frozen: false }, { action: 'set-panel', panel: true },
    { action: 'recover-group', id: 'x000015' }, { action: 'set-preset', preset: 'latest' },
  ];
  for (const action of valid) assert.deepEqual(parseDashboardControl(action), action);
  for (const action of [
    { action: 'delete-offload', id: 't01.txt' }, { action: 'set-frozen', frozen: 'true' },
    { action: 'set-panel', panel: true, sessionId: 'other' }, { action: 'set-preset', preset: 'unknown' },
    { action: 'recover-group', id: 'constructor' }, { action: 'recover-group', id: 'x000001/../secret' },
  ]) assert.throws(() => parseDashboardControl(action));
  for (const request of [
    { kind: 'group', id: 'x000001', offset: -1 }, { kind: 'offload', id: 't01.txt', offset: 1.5 },
    { kind: 'group', id: 'x000001', sourceOffset: '1' }, { kind: 'version', commit: 'etc' },
    { kind: 'offloads', cursor: '1e1' }, { kind: 'versions', query: 'a'.repeat(257) },
    { kind: 'groups', limit: 0 }, { kind: 'version', commit: 'v000001', path: '/foo' },
  ]) assert.throws(() => parseDashboardBrowse(request));
  assert.deepEqual(parseDashboardBrowse({ kind: 'version', commit: 'v000015', limit: 111, cursor: '1', query: 'a' }),
    { kind: 'version', commit: 'v000015', limit: 50, cursor: '1', query: 'a' });
});

test('Typert bridge registers once, streams changes, validates result identities and releases pending subscriptions', async t => {
  const { state, core } = fixture(t);
  const [a] = core.sync([{ id: 'a', role: 'user', content: 'x'.repeat(13000) }]);
  const listeners = new Set<() => void>();
  let unregistered = 0, calls = 0;
  const adapter: DashboardAdapter = {
    read: id => id === 'one' ? dashboard(state) : undefined,
    control: (id, action) => {
      calls++;
      if (id !== 'one') return { ok: false, message: 'unknown' };
      if (action.action === 'set-frozen') state.frozen = action.frozen;
      for (const f of listeners) f();
      return { ok: true, data: { frozen: state.frozen } };
    },
    browse: (id, q) => id === 'one' ? browse(core, q) : { ok: true, group: { id: 'r123456' } },
    subscribe: (_, notify) => { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
  interface Service {
    read(id: string): Promise<DashboardSnapshot>;
    control(id: string, action: unknown): Promise<{ ok: boolean }>;
    follow(id: string, signal?: AbortSignal): AsyncGenerator<DashboardSnapshot>;
    browse(id: string, q: unknown): Promise<DashboardBrowseResult>;
  }
  const extra = { id: 'settings' };
  let remote!: Service;
  const release = registerDashboard({
    provide(name: string, s: Service) {
      assert.equal(name, DASHBOARD_SERVICE);
      remote = s;
      return () => { unregistered++; };
    },
    get: () => ({ register({ invocations }: { invocations: unknown[] }) {
      assert.deepEqual(invocations, [...DASHBOARD_DESCRIPTORS, extra]);
      return () => { unregistered++; };
    } }),
  }, adapter, [extra]);
  for (const route of DASHBOARD_DESCRIPTORS) assert.equal(route.parameters[0].wire, 'sessionId');
  await assert.rejects(remote.read('../bad'), /Session identity/);
  await assert.rejects(remote.read('other'), /unavailable/);
  assert.equal((await remote.control('one', { action: 'delete-offload', id: 't01.txt' })).ok, false);
  assert.equal(calls, 0);
  const group = checked(await remote.browse('one', { kind: 'group', id: a.id }), 'group').group;
  assert.equal(group.nextOffset, DASHBOARD_TEXT_LIMIT);
  assert.equal((await remote.browse('other', { kind: 'group', id: a.id })).ok, false);
  const follow = remote.follow('one');
  assert.equal((await follow.next()).value.frozen, false);
  const change = follow.next();
  await remote.control('one', { action: 'set-frozen', frozen: true });
  assert.equal((await change).value.frozen, true);
  const abort = new AbortController();
  const second = remote.follow('one', abort.signal);
  await second.next();
  abort.abort();
  assert.equal(listeners.size, 1);
  const waiting = follow.next();
  release();
  release();
  assert.equal((await waiting).done, true);
  assert.equal(listeners.size, 0);
  assert.equal(unregistered, 2);
  assert.equal((await remote.control('one', { action: 'set-frozen', frozen: false })).ok, false);
});
