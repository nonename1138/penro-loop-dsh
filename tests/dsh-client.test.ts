/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { DASHBOARD_DESCRIPTORS } from '../integrations/dsh-dashboard.ts';
import { settingsInvocations } from '../integrations/dsh-preferences.ts';

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const dock = 'conversation.composer.dock';
const panel = 'conversation.session.panel.section';
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const ok = (value: unknown) => ({ ok: true, value });
const submit = { preventDefault() {} };

// Exercise the production loader and slot callbacks without bundling a second copy of React.
type Props = Record<string, any>;
type Element = { type: string | ((props: Props) => Element); props: Props };
function harness(remote: Props = {}) {
  const slots: Record<string, Props> = {};
  const storage = new Map<string, string>();
  let plugin: Props, spec: Props, dictionaries: Props, unmounted = false;
  let state: any[] = [], cursor = 0;
  const react = {
    Fragment: 'fragment', useId: () => 'test',
    createElement(type: Element['type'], props: Props, ...children: any[]) {
      return { type, props: { ...props, children: children.flat(Infinity) } };
    },
    useState(initial: any) {
      const i = cursor++;
      if (!(i in state)) state[i] = initial;
      return [state[i], (value: any) => { state[i] = value; }];
    },
    useRef: (initial: any) => react.useState({ current: initial })[0],
    useEffect(effect: () => unknown) {
      const i = cursor++;
      if (!(i in state)) state[i] = effect();
    },
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  };
  const load = (entry: Props) => {
    assert.equal(entry.id, 'penro-loop');
    plugin = entry.factory((id: string) => { assert.equal(id, 'react'); return react; });
  };
  runInNewContext(source, { window: { __ModuleLoader__: { load } }, AbortController, setTimeout, clearTimeout,
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) } });
  const t = (key: string) => {
    assert.ok(dictionaries.zh[key] && dictionaries.en[key], `missing locale key ${key}`);
    return dictionaries.zh[key];
  };
  const dispose = plugin!.apply({
    effect: (install: () => void) => install(),
    locale: { register: (_ns: string, dict: Props) => { dictionaries = dict; }, bind: () => t },
    slots: {
      inject: (_name: string, register: () => void) => register(),
      register(entry: Props, component: unknown) { slots[entry.name] = { ...entry, component }; },
    },
    remote: { $mount(params: Props) { spec = params; return () => { unmounted = true; }; } },
    inject: (services: string[], install: (ctx: Props) => () => void) => {
      assert.deepEqual(Array.from(services), ['remote:penroDashboard', 'remote:penroSettings']);
      return { dispose: install({ remote }) };
    },
  });
  function view(type: Element['type'], props: Props) {
    const memory: unknown[] = [];
    return () => {
      state = memory; cursor = 0;
      assert.equal(typeof type, 'function');
      return (type as (props: Props) => Element)({ ...props, t });
    };
  }
  return { slots, dispose, storage, spec: spec!, dictionaries: dictionaries!, unmounted: () => unmounted, view, t };
}

function elements(node: Element): Element[] {
  return [node, ...node.props.children.filter((child: any) => child?.props).flatMap(elements)];
}
function find(node: Element, match: (element: Element) => boolean) {
  const el = elements(node).find(match);
  assert.ok(el, `missing control ${match}`);
  return el;
}
const button = (node: Element, text: string) => find(node, child => child.type === 'button' && child.props.children.includes(text));
const form = (node: Element) => find(node, child => child.type === 'form');

test('DSH client registers four slots, bilingual labels and a single matching host contract', async () => {
  const app = harness();
  assert.deepEqual(Object.keys(app.slots), [dock, panel, 'settings.section', 'settings.section.icon']);
  assert.equal(app.slots[panel].label(), 'Penro Loop');
  assert.deepEqual(Object.keys(app.dictionaries.zh), Object.keys(app.dictionaries.en));
  assert.equal(app.spec.package, 'penro-loop');
  const wire = (descriptors: unknown) => JSON.parse(JSON.stringify(descriptors, (key, v) => key === 'description' ? undefined : v));
  assert.deepEqual(wire(app.spec.descriptors), wire([...DASHBOARD_DESCRIPTORS, ...settingsInvocations]));
  await app.dispose();
  assert.ok(app.unmounted());
});

test('dock and panel share a stream per session, discard unrelated snapshots and release the final subscription', async () => {
  const signals: AbortSignal[] = [];
  const controls: string[] = [];
  const snapshot = { sessionId: 'a', revision: 1, preset: 'latest', panelVisible: true, usableWindow: 1000, input: 250,
    savedTokens: 50, logicalInput: 300, cacheHitRate: .8, cacheObservedRequests: 1, cacheObservedInput: 500,
    requests: 2, cost: { usage: {} }, records: {} };
  const app = harness({ penroDashboard: {
    async *follow(_id: string, signal: AbortSignal) {
      signals.push(signal);
      yield snapshot;
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    },
    control(id: string, op: Props) { controls.push(id, op.action); return ok({ ok: true }); },
    read: () => ok({ ...snapshot, revision: 2, frozen: true }),
    browse: () => ok({ ok: true, kind: 'group', group: { id: 'r000009', text: 'unexpected' } }),
  } });
  const a = app.slots[panel].inject('a'), other = app.slots[dock].inject('b');
  assert.equal(a.client, app.slots[dock].inject('a').client);
  assert.notEqual(a.client, other.client);
  const off1 = a.client.subscribe(() => {}), off2 = a.client.subscribe(() => {});
  const off3 = other.client.subscribe(() => {});
  try {
    await tick();
    assert.equal(signals.length, 2);
    assert.equal(a.client.getSnapshot().data.sessionId, 'a');
    assert.equal(other.client.getSnapshot().data, null);
    assert.match(other.client.getSnapshot().error, /不符/);
    const entry = app.view(app.slots[dock].component, a)();
    const strip = app.view(entry.type, entry.props)();
    const title = find(strip, el => el.type === 'button').props.title;
    assert.match(title, /25%/);
    assert.match(title, /缓存命中 80% \(部分回执\)/);
    assert.doesNotMatch(title, /30%|\$/);
    const panelEntry = app.view(app.slots[panel].component, a)();
    const render = app.view(panelEntry.type, panelEntry.props);
    await button(render(), '冻结').props.onClick();
    assert.deepEqual(controls, ['a', 'set-frozen']);
    assert.equal(button(render(), '恢复运行').props.disabled, false);
    await assert.rejects(a.client.browse({ kind: 'group', id: 'r000001' }), /不符/);
    off1();
    assert.equal(signals[0].aborted, false);
  } finally { off2(); off3(); await app.dispose(); }
  assert.ok(signals.every(s => s.aborted));
  assert.equal(a.client.getSnapshot().data, null);
});

test('settings stage and validate changes, surface host failures and save only modified fields', async () => {
  const saved: Props[] = [];
  const app = harness({ penroSettings: {
    get: () => ok({ lightModel: true, lambda: 1.8, model: 'private', root: 'private' }),
    save(patch: Props) { saved.push(structuredClone(patch)); return ok(saved.length === 1 ? { ok: false, message: '写入失败' } : { ok: true }); },
  } });
  const slot = app.slots['settings.section'];
  const render = app.view(slot.component, slot.inject());
  render(); await tick();
  const change = (label: string, value: string) => find(render(), e => e.props['aria-label'] === label).props.onChange({ target: { value } });
  change('默认会话策略', 'paper-v1');
  const paperLabels = elements(render()).flatMap(el => el.props.children).filter(text => typeof text === 'string');
  assert.ok(paperLabels.some(s => s.includes('论文版固定为 1') && s.includes('只影响日常和实验策略')));
  assert.ok(paperLabels.some(s => s.includes('论文版固定为 2') && s.includes('只影响日常和实验策略')));
  assert.ok(paperLabels.some(s => s.includes('所有模型') && s.includes('内置参考单价')));
  change('默认会话策略', '');
  change('可用窗口上限', '1.5');
  assert.ok(button(render(), '保存更改').props.disabled);
  change('可用窗口上限', '128000');
  change('保守系数 λ', '');
  change('普通输入', '0.25');
  change('缓存读取', '0');
  change('输出', '0');
  await form(render()).props.onSubmit(submit);
  assert.equal(saved.length, 0);
  change('缓存读取', '0.10');
  await form(render()).props.onSubmit(submit);
  assert.deepEqual(saved[0], { usableWindow: 128000, lambda: null, priceRates: [0.25, 0.1, 0] });
  assert.ok(find(render(), el => el.props.role === 'alert').props.children.includes('写入失败'));
  await form(render()).props.onSubmit(submit);
  assert.equal(saved.length, 2);
  assert.ok(button(render(), '保存更改').props.disabled);
  button(render(), '恢复默认值').props.onClick();
  assert.equal(saved.length, 2);
  await form(render()).props.onSubmit(submit);
  assert.deepEqual(saved[2], { lightModel: null, usableWindow: null, priceRates: null });
  find(render(), e => e.props.role === 'switch').props.onClick();
  assert.deepEqual(JSON.parse([...app.storage.values()][0]), { showCost: true, showStatusBar: false });
  await app.dispose();
});

test('archive reading preserves version and page coordinates, renders literal text and drops commit for original sources', async () => {
  const app = harness();
  const replies = [
    { items: [{ id: 'x000001', text: 'first' }] },
    { group: { text: '<b>literal text</b>', nextOffset: 19, sources: [] } },
    { group: { text: 'page two', sources: [{ id: 'r000002' }], nextSourceOffset: 1 } },
    { group: { text: 'page two', sources: [{ id: 'r000003' }] } },
  ];
  let path: Props[] = [{ request: { kind: 'version', commit: 'c1', query: 'first', cursor: '50' } }];
  const props = { client: { browse: async () => replies.shift() }, path, setPath: (next: Props[]) => { path = next; } };
  const root = app.view(app.slots[panel].component, app.slots[panel].inject('a'))();
  const session = app.view(root.type, { ...root.props, client: { getSnapshot: () => ({ data: { panelVisible: true } }) } });
  find(session(), el => el.props.label === 'brand').props.select('archive');
  const archive = find(session(), el => el.props.label === 'brand').props.children[0];
  const page = find(app.view(archive.type, archive.props)(), el => !!el.props.path);
  async function readPage() {
    const render = app.view(page.type, { ...props, path });
    render(); await tick(); return render();
  }
  const first = await readPage();
  find(first, el => el.props.className === 'pn-entry').props.onClick();
  assert.deepEqual(structuredClone(path.at(-1)?.request), { kind: 'group', commit: 'c1', id: 'x000001' });
  const group = await readPage();
  assert.deepEqual(find(group, el => el.type === 'pre').props.children, ['<b>literal text</b>']);
  button(group, '下一页').props.onClick();
  button(await readPage(), '更多来源').props.onClick();
  assert.deepEqual(structuredClone(path.at(-1)?.request), { kind: 'group', commit: 'c1', id: 'x000001', offset: 19, sourceOffset: 1 });
  find(await readPage(), el => el.props.className === 'pn-entry').props.onClick();
  assert.deepEqual(structuredClone(path.at(-1)?.request), { kind: 'group', id: 'r000003' });
  assert.equal(path[0].request.cursor, '50');
  assert.equal(app.storage.size, 0);
  await app.dispose();
});

test('panel switches policies only while idle, restores a hidden section and keeps record category after a read', async () => {
  const app = harness();
  const data = { panelVisible: false, preset: 'latest', busy: true, input: 200, usableWindow: 1000,
    records: { offloads: [{ id: 'example.txt', tool: 'sample' }] },
    cost: { pricingSource: 'reference', actualUsd: 0.1, baselineUsd: 0.2, savedUsd: 0.1 } };
  const controls: Props[] = [];
  const entry = app.view(app.slots[panel].component, app.slots[panel].inject('only'))();
  const render = app.view(entry.type, { ...entry.props, client: {
    getSnapshot: () => ({ data }), control: (op: Props) => controls.push(structuredClone(op)),
  } });
  button(render(), '展开面板').props.onClick();
  data.panelVisible = true;
  const tabs = () => find(render(), el => el.props.label === 'brand').props;
  const overview = tabs().children[0];
  const body = app.view(overview.type, overview.props);
  assert.ok(button(body(), '论文版').props.disabled);
  data.busy = false;
  const active = body();
  assert.equal(button(active, '论文版').props.disabled, false);
  assert.ok(elements(active).some(el => el.props.children.includes('内置参考单价')));
  button(active, '论文版').props.onClick();
  assert.deepEqual(controls, [{ action: 'set-panel', panel: true }, { action: 'set-preset', preset: 'paper-v1' }]);
  tabs().select('records');
  const activity = tabs().children[0];
  const records = app.view(activity.type, activity.props);
  find(records(), el => el.props.label === 'records').props.select('offloads');
  find(records(), el => el.props.className === 'pn-entry').props.onClick();
  const reader = records();
  assert.deepEqual(structuredClone(reader.props.initial), { kind: 'offload', id: 'example.txt' });
  reader.props.leave();
  assert.equal(find(records(), el => el.props.label === 'records').props.value, 'offloads');
  assert.equal(controls.length, 2);
  await app.dispose();
});
