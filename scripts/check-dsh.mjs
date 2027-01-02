// Offline integration check. Run with python -B scripts/run-desktop.py after building.
// The model, program bodies and synthetic output are scripted. DSH owns tool dispatch.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

assert.ok(process.env.DSH_INSTALL_DIR && process.versions.electron, 'Use scripts/run-desktop.py in Desktop');
const host = createRequire(resolve(process.env.DSH_INSTALL_DIR, 'package.json'));
const load = name => host(`@deepseek-ai/dsh-${name}`);
const { Context } = host('@deepseek-ai/cordis');
const { LlmAdapter, CONTEXT_WINDOW_EXCEEDED_CODE, createUserMessage } = load('llm');
const { validateSessionLog } = load('session-store');
const manifest = host('./package.json');
assert.equal(manifest.name, '@deepseek-ai/dsh');
const legacyPressure = manifest.version === '0.4.0-alpha.1';
assert.ok(legacyPressure || manifest.version === '0.4.1-alpha.2', `Unqualified Desktop test host ${manifest.version}`);
const plugin = await import('penro-loop');
assert.equal(plugin.name, 'penro-loop');
assert.equal(typeof plugin.Config?.['~standard']?.validate, 'function');
const root = mkdtempSync(join(tmpdir(), 'penro-check-'));
const storageRoot = join(root, 'archives');
const sessionId = randomUUID();
const agentOptions = { provider: 'offline', model: 'scripted' };
const text = value => ({ type: 'text', text: value });
const content = message => message.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
const call = (id, args, name = 'penro_context') => ({ type: 'tool-call', id, name, arguments: JSON.stringify(args) });
const evidence = `original-${randomUUID()}`;
const latest = `keep-${randomUUID()}`;
const toolEvidence = `tool-${randomUUID()}`;
const payload = 'synthetic tool output\n'.repeat(100) + toolEvidence + '\n' + 'more synthetic data\n'.repeat(11000);
const overflow = Symbol('provider-confirmed overflow');
const validate = async session => validateSessionLog(session.header, await session.readEvents(), session.inheritedEventCount);

class Scripted extends LlmAdapter {
  inputTokens = 1000;
  replies = [];
  requests = [];
  async resolveModel(provider, id) {
    return { provider, id, name: id, context: { contextWindow: id === 'narrow' ? 112000 : 256000 } };
  }
  async *stream(request) {
    request.signal?.throwIfAborted();
    this.requests.push(request);
    const next = this.replies.shift();
    assert.ok(next, `Unexpected request ${request.purpose ?? 'conversation'}`);
    if (next === overflow) {
      const failure = { code: CONTEXT_WINDOW_EXCEEDED_CODE, message: 'Synthetic overflow for checkpoint recovery' };
      yield { type: 'finish', reason: { kind: 'error', failure } };
      return;
    }
    const block = typeof next === 'function' ? next(request) : next;
    const isTool = block.type === 'tool-call';
    yield { type: 'block-start', index: 0, blockType: block.type };
    yield isTool
      ? { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      : { type: 'text-delta', index: 0, text: block.text };
    yield { type: 'block-end', index: 0, block };
    yield { type: 'usage', usage: { inputTokens: this.inputTokens, cacheReadTokens: 9000, cacheWriteTokens: 500, outputTokens: 200 } };
    yield { type: 'finish', reason: { kind: isTool ? 'tool-calls' : 'stop' } };
  }
}

// The desktop registry owns dispatch, child IDs, events and tool result rendering.
// Script only the program body, with no subprocess or real user session.
function mountPrograms(ctx) {
  const { PtcToolRegistry } = load('tool-registry-ptc');
  ctx.provide('workingDirectory', { ensure: async () => root, get: () => root });
  const runtime = {
    language: 'typescript',
    resolve: request => ({ ...request, timeoutMs: null }),
    async release() {},
    async run({ program, bindings }) {
      const tools = bindings[0].functions;
      const output = [];
      for (const step of JSON.parse(program)) {
        if (typeof step === 'string') { output.push(text(step)); continue; }
        const result = await tools[step.tool ?? 'penro_context'](step.args);
        output.push(text(typeof result === 'string' ? result : result.text));
      }
      return { output };
    },
  };
  new PtcToolRegistry(ctx, { name: 'run_code', host: 'independent', runtime }).mountRoot();
}

const program = (id, steps, description = 'Inspect selected offline archive records') =>
  call(id, { code: JSON.stringify(steps), description }, 'run_code');
async function checkPrograms({ ctx, session, ask }) {
  const fixture = id => program(id, [{ tool: 'synthetic_output', args: {} }]);
  const fileOf = (messages, id) => {
    const file = content(messages.find(m => m.toolCallId === id)).match(/\bt\d+\.txt\b/)?.[0];
    assert.ok(file);
    return file;
  };
  const read = (id, offset = 0) => ({ args: { action: 'read', id, offset } });
  const counters = async () => (await ctx.penroDashboard.read(session.id)).counters;
  const lookup = await ask('Inspect the offline record.', program('lookups', [
    { args: { action: 'find', queries: ['offline record'] } },
    { args: { action: 'find', queries: ['absent-' + randomUUID()] } },
  ]), text('OK'));
  const found = content(lookup.find(m => m.toolCallId === 'lookups'));
  const ids = [...found.matchAll(/self_id: (r\d+)/g)].map(m => m[1]);
  assert.equal(ids.length, 2, found.slice(0, 280));
  assert.equal(ids[0], ids[1]);
  assert.ok(found.includes('No matching current groups.'));
  const groups = await browse(ctx, session.id, { kind: 'groups' });
  assert.ok(groups.items.some(g => g.id === ids[0] && g.text?.includes('run_code')));
  let file;
  const messages = await ask('Read an archive.', fixture('wrapped-fixture'), request => {
    file = fileOf(request.messages, 'wrapped-fixture');
    return program('wrapped-read', [read(file)]);
  }, () => program('again', [read(file, 100), read(file)]), text('OK'));
  assert.equal((await counters()).offloadRereads, 1);
  const page = content(messages.find(m => m.toolCallId === 'wrapped-read'));
  assert.ok(page.includes(toolEvidence), page.slice(-200));
  assert.equal((await counters()).offloads, 1);
  let pending;
  await ask('Mention a path without reading it.', fixture('unread'), request => {
    pending = fileOf(request.messages, 'unread');
    return program('mention', ['no file opened'], `Inspect tool-out/${pending}`);
  }, text('OK'));
  assert.equal((await counters()).offloadRereads, 1, 'a description is not a read');
  const mixed = await ask('Read after expiry and include unrelated output.',
    program('mixed', [read(pending), { tool: 'synthetic_output', args: {} }]), text('OK'));
  assert.notEqual(fileOf(mixed, 'mixed'), pending);
  assert.equal((await counters()).offloadRereads, 1, 'a later turn cannot revive a trial');
  assert.equal((await counters()).offloads, 3, 'mixed output still needs a preview');
  console.log('PASS PTC grouped lookup, paged reads, description, expiry and mixed output');
}

async function run(mode, check, id = sessionId, ptc = false, options = {}) {
  const ctx = new Context();
  ctx.provide('profileContext', { dir: root, runtimeVersion: manifest.version });
  const model = new Scripted();
  const errors = [];
  let handle;
  try {
    for (const name of ['typert-registry', 'session-store', 'session-data-persisted', 'session-projection',
      'system-prompt', 'tools', 'tool-registry-native', 'commands', 'llm', 'agent', 'agent-loop', 'token-meter',
      'compaction-basic', 'command-compact']) {
      if (ptc && name === 'tool-registry-native') continue;
      const pkg = load(name);
      await ctx.plugin(pkg.default ?? pkg, name === 'compaction-basic' ? options.compaction : undefined);
    }
    if (ptc) mountPrograms(ctx);
    await ctx.plugin(load('session-persistence-jsonl'), { root: join(root, 'sessions') });
    ctx.llm.registerAdapter(['offline'], model);
    ctx.on('agent/error', event => { errors.push(event.error); });
    ctx.tools.register({
      name: 'synthetic_output', host: 'independent', description: 'Return the local test fixture.',
      parameters: { type: 'object', properties: {} },
      output: { schema: { type: 'string' }, render: (_, value) => [text(value)] },
      execute: async () => payload,
    });
    if (mode !== 'removed') {
      await ctx.plugin(plugin, { root: storageRoot, ...options.penro });
    }
    await new Promise(resolve => setImmediate(resolve));
    handle = mode === 'create'
      ? await ctx.agents.create({ sessionId: id, agentOptions, meta: { cwd: root } })
      : await ctx.agents.resume({ resumeSessionId: id, agentOptions });
    const { agent } = handle;
    const { session } = agent;
    assert.equal(ctx.sessions.get(id), session);
    assert.equal(!!ctx.tools.get(ptc ? 'run_code' : 'penro_context', agent), mode !== 'removed');
    assert.equal(!!ctx.commands.find(agent, 'penro'), mode !== 'removed');
    const command = async line => {
      const { result } = await ctx.commands.execute(agent, line, [], AbortSignal.timeout(10000));
      assert.equal(result.kind, 'success', result.text);
      return result.text;
    };
    const drive = async (agent, prompt, ...replies) => {
      const { session } = agent;
      const start = session.seq;
      model.replies.push(...replies);
      agent.followup(createUserMessage({ source: { kind: 'user' }, content: [text(prompt)] }));
      await agent.whenIdle();
      if (errors.length) throw errors[0];
      const events = await session.readEvents(start);
      for (const event of events) {
        if (event.type === 'tool/result' && event.data.message.isError) assert.fail(content(event.data.message).slice(0, 600));
      }
      const end = events.findLast(e => e.type === 'turn/end');
      assert.equal(end?.data.reason.kind, 'completed', JSON.stringify(end?.data));
      assert.equal(model.replies.length, 0, 'Agent stopped before completing the requested tool chain');
      await validate(session);
      return model.requests.at(-1).messages;
    };
    await validate(session);
    await check({ ctx, session, agent, command, ask: drive.bind(null, agent), drive, model });
    await validate(session);
  } finally {
    try { await handle?.dispose(); } finally { await ctx.fiber.dispose(); }
  }
}

const summary = 'Parsed and checked the synthetic records.';
const includes = (messages, needle) => messages.some(message => content(message).includes(needle));
async function browse(ctx, id, request) {
  const result = await ctx.penroDashboard.browse(id, request);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.kind, request.kind);
  return result;
}
async function recover(ask, groupId, file) {
  const messages = await ask('Read both pieces of archived evidence.',
    call('recover-original', { action: 'recover', id: groupId }),
    call('read-output', { action: 'read', id: file, offset: payload.indexOf(toolEvidence) }), text('Recovered both.'));
  assert.ok(content(messages.find(m => m.toolCallId === 'recover-original')).includes(evidence));
  assert.ok(content(messages.find(m => m.toolCallId === 'read-output')).includes(toolEvidence));
}
async function checkBridge() {
  for (const ptc of [false, true]) {
    const id = randomUUID();
    const marker = randomUUID();
    const visible = async ({ ctx, session }) => {
      const { items } = await browse(ctx, session.id, { kind: 'groups', query: marker });
      assert.ok(items.some(g => g.text?.includes('question-' + marker)));
      assert.ok(items.some(g => g.text?.includes('answer-' + marker)));
      return items.map(g => g.id);
    };
    let groups;
    await run('create', async env => {
      const messages = await env.ask('question-' + marker, text('answer-' + marker));
      if (ptc) {
        const sdk = messages.filter(m => m.role === 'system').map(content).join('\n');
        assert.match(sdk, /tools\.penro_context: \(args: \{/);
        assert.match(sdk, /end_id\?: string \| null/);
        assert.match(sdk, /correction\?: boolean \| null/);
      }
      groups = await visible(env);
      assert.deepEqual(await visible(env), groups);
    }, id, ptc);
    await run('resume', async env => assert.deepEqual(await visible(env), groups), id, ptc);
  }
  console.log('PASS typed PTC signature and immediate native/PTC archive on refresh and resume');

  if (legacyPressure) return;
  await run('create', async ({ ctx, session, agent, ask }) => {
    await ask('Global policy.', text('OK'));
    assert.equal((await ctx.penroDashboard.read(session.id)).usableWindow, 153600);
    agent.model.select({ provider: 'offline', model: 'narrow' });
    await ask('Model-specific policy.', text('OK'));
    assert.equal((await ctx.penroDashboard.read(session.id)).usableWindow, 62000);
  }, randomUUID(), false, { compaction: { thresholdRatio: .6, modelPolicies: [
    { provider: 'offline', model: 'narrow', headroomTokens: 50000 },
  ] } });
  console.log('PASS global and model-specific DSH compaction budgets');

  const id = randomUUID();
  const isNotice = m => m.source?.kind === 'penro-loop' && m.source.form === 'notice' &&
    !m.source.isReceipt && !m.source.isDeleted;
  const options = { penro: { usableWindow: 40000 } };
  await run('create', async ({ ctx, ask, model, session, command }) => {
    model.inputTokens = 29900;
    let triggers = 0;
    for (let i = 0; i < 5; i++) {
      const request = await ask(`old message ${i} ` + 'test word '.repeat(3200), text('short reply'));
      assert.ok(request.filter(isNotice).length <= 1);
      if (request.some(isNotice)) triggers++;
      assert.equal(session.deriveMessages().some(isNotice), false);
    }
    assert.ok(triggers >= 2, 'Expected repeated high-pressure reminders');
    assert.equal((await ctx.penroDashboard.read(id)).usableWindow, 40000);
    assert.equal((await session.readEvents()).filter(e => e.type === 'user/message' && isNotice(e.data)).length, triggers);
    model.inputTokens = 100;
    await ask('Pressure falling.', text('OK'));
    assert.equal((await ask('Low pressure.', text('OK'))).some(isNotice), false);
    await command('/penro freeze');
    model.inputTokens = 29900;
    await ask('Frozen at high pressure.', text('OK'));
    assert.equal((await ask('Still frozen.', text('OK'))).some(isNotice), false);
  }, id, false, options);
  await run('resume', async ({ session, ask }) => {
    assert.equal(session.deriveMessages().some(isNotice), false);
    assert.equal((await ask('Resume frozen.', text('OK'))).some(isNotice), false);
  }, id, false, options);
  console.log('PASS notice expiry, low pressure, freeze, immutable log and restart');
}

let saved;
let groupId;
let file;
try {
  await checkBridge();
  await run('create', checkPrograms, randomUUID(), true);
  console.log(`DSH ${manifest.version}, Electron ${process.versions.electron}, Node ${process.versions.node}, offline adapter`);
  await run('create', async ({ ctx, session, command, ask, model, drive }) => {
    assert.ok(ctx.typert.getPackage('penro-loop', 'host'));
    const initial = await ctx.penroDashboard.read(sessionId);
    assert.equal(initial.preset, 'latest');
    assert.equal(initial.frozen, false);
    await assert.rejects(ctx.penroDashboard.read(randomUUID()));
    const first = await ask(`Inspect the records. ${'record '.repeat(250)} ${evidence} ${'record '.repeat(500)}`,
      call('fixture', {}, 'synthetic_output'), text('Records inspected.'));
    assert.ok(model.requests[0].tools.some(t => t.name === 'penro_context'));
    const preview = content(first.find(m => m.toolCallId === 'fixture'));
    assert.ok(preview.length < payload.length && !preview.includes(toolEvidence), 'Expected an offload preview');
    file = preview.match(/\bt\d+\.txt\b/)?.[0];
    assert.ok(file, 'No offload reference');
    assert.equal(readFileSync(join(storageRoot, sessionId, 'tool-out', file), 'utf8'), payload);
    const next = await ask(latest, call('lookup', { action: 'find', queries: ['Inspect the records.'] }), request => {
      const hits = content(request.messages.find(m => m.toolCallId === 'lookup'));
      assert.match(hits, /self_id: r\d{6,}/);
      const id = hits.match(/^r\d{6,}/m)?.[0];
      assert.ok(id, hits);
      return call('edit', { action: 'replace', changes: [{ start_id: id, text: summary }] });
    }, text('Ready to continue.'));
    assert.ok(includes(next, summary) && includes(next, latest), 'Model did not receive the summary and current request');
    assert.ok(!includes(next, evidence), 'Original still in model input');
    assert.ok((await session.readEvents()).some(e => e.type === 'user/message' && content(e.data).includes(evidence)));
    assert.ok(readFileSync(join(storageRoot, sessionId, 'history.txt'), 'utf8').includes(evidence));
    assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 0);
    const status = await ctx.penroDashboard.read(sessionId);
    assert.equal(status.input, 10500, 'Count disjoint DSH input, cache-read and cache-write usage');
    assert.equal(status.counters.localCompactions, 1);
    assert.equal(status.counters.offloads, 1);
    assert.equal(status.counters.nativeCompactions, 0);
    const groups = await browse(ctx, sessionId, { kind: 'groups' });
    groupId = groups.items.find(g => g.text?.includes(summary))?.id;
    assert.match(groupId, /^x\d+$/);
    const detail = await browse(ctx, sessionId, { kind: 'group', id: groupId });
    assert.ok(detail.group.sources.length > 0);
    const files = await browse(ctx, sessionId, { kind: 'offloads' });
    assert.ok(files.items.some(item => item.id === file));
    const page = await browse(ctx, sessionId, { kind: 'offload', id: file });
    assert.ok(page.offload.nextOffset > 0 && page.offload.content.includes(toolEvidence));
    assert.equal((await ctx.penroDashboard.browse(sessionId, { kind: 'offload', id: '../invalid.txt' })).ok, false);
    console.log('PASS Typert, usage, native tool dispatch, offload, find, replace, source archive and latest request');
    const at = session.seq - 1;
    const afterCut = `private-to-parent-${randomUUID()}`;
    await ask(afterCut, text('Parent-only response.'));
    const childId = randomUUID();
    const data = await session.readonlyView().fork(childId, { at, meta: { parentSession: sessionId, origin: 'subagent' } });
    const child = await ctx.agents.createFromData(data, { mode: 'create', agentOptions });
    try {
      assert.equal(child.agent.session.inheritedEventCount, at + 1);
      assert.equal((await ctx.penroDashboard.read(childId)).requests, 0, 'Inherited requests belong to the parent');
      const childInput = await drive(child.agent, 'Resume child.', text('Checked fork.'));
      assert.ok(includes(childInput, summary) && !includes(childInput, afterCut));
      assert.equal(readFileSync(join(storageRoot, childId, 'tool-out', file), 'utf8'), payload);
      const childHistory = readFileSync(join(storageRoot, childId, 'history.txt'), 'utf8');
      assert.ok(childHistory.includes(evidence) && !childHistory.includes(afterCut));
      await recover(drive.bind(null, child.agent), groupId, file);
    } finally { await child.dispose(); }
    await command('/penro freeze');
    saved = session.deriveMessages();
    console.log('PASS fork-local recovery of archived evidence and tool output, parent tail excluded');
  });
  await run('resume', async ({ ctx, session, command, ask }) => {
    assert.deepEqual(session.deriveMessages(), saved);
    assert.equal((await ctx.penroDashboard.read(sessionId)).frozen, true);
    const replayed = await ctx.penroDashboard.read(sessionId);
    assert.equal(replayed.counters.localCompactions, 1);
    assert.equal(replayed.counters.offloads, 1);
    await command('/penro status');
    await command('/penro unfreeze');
    assert.equal((await ctx.penroDashboard.read(sessionId)).frozen, false);
    for (const frozen of [true, false]) {
      const result = await ctx.penroDashboard.control(sessionId, { action: 'set-frozen', frozen });
      assert.equal(result.ok, true, result.message);
      assert.equal((await ctx.penroDashboard.read(sessionId)).frozen, frozen);
    }
    await recover(ask, groupId, file);
    saved = session.deriveMessages();
    console.log('PASS persisted replay, commands, dashboard controls, recovery after a fresh Cordis startup');
  });
  await run('removed', async ({ session, ask }) => {
    assert.deepEqual(session.deriveMessages(), saved);
    const next = await ask('Continue after disabling Penro.', text('Continued.'));
    assert.ok(includes(next, summary) && includes(next, latest));
    console.log('PASS native continuation from stored log without Penro');
  });
  await run('create', async ({ ctx, session, ask, model }) => {
    await ask('Historical rows. '.repeat(900), text('Read old data.'));
    const recovered = await ask(latest, overflow, text('Host condensed the old rows.'), text('Resumed after overflow.'));
    assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 1);
    assert.ok(includes(recovered, latest) && includes(recovered, 'Host condensed the old rows.'));
    assert.equal(recovered.filter(m => m.source?.kind === 'compact-checkpoint').length, 1);
    const events = await session.readEvents();
    assert.equal(events.filter(e => e.type === 'compaction/end' && !e.data.error).length, 1);
    const next = await ask('Continue with the checkpoint.', text('Continued.'));
    assert.equal(next.filter(m => m.source?.kind === 'compact-checkpoint').length, 1);
    assert.equal((await ctx.penroDashboard.read(session.id)).counters.nativeCompactions, 1);
    console.log('PASS host overflow fallback, single checkpoint, retry, Penro synchronization');
  }, randomUUID());
  await run('create', async ({ ctx, session, command, ask, model }) => {
    await ask('Earlier task. '.repeat(800), text('Work completed.'));
    await ask(latest, text('Current task retained.'));
    model.replies.push(text('Manual checkpoint.'));
    await command('/compact');
    const messages = await ask('Check the manual checkpoint.', text('Done.'));
    assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 1);
    assert.equal(messages.filter(m => m.source?.kind === 'compact-checkpoint').length, 1);
    assert.equal((await ctx.penroDashboard.read(session.id)).counters.nativeCompactions, 1);
    console.log('PASS manual /compact, native checkpoint preserved once');
  }, randomUUID());
  await run('create', async ({ ctx, session, agent, ask, model }) => {
    // Stay below the wide threshold, then cross the selected host’s narrow threshold.
    const repetitions = legacyPressure ? 5500 : 9500;
    for (let turn = 0; turn < 4; turn++) {
      await ask(`Earlier work ${turn}. ` + 'line of data. '.repeat(repetitions), text('Recorded.'));
    }
    assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 0);
    if (!legacyPressure) assert.equal((await ctx.penroDashboard.read(session.id)).usableWindow, 256000 - 32768);
    agent.model.select({ provider: 'offline', model: 'narrow' });
    const result = await ask(latest, text('Prior work for the smaller model.'), text('Resumed on narrow.'));
    assert.equal(session.requestHeader().config.model, 'narrow');
    assert.ok(includes(result, latest));
    assert.equal(result.filter(m => m.source?.kind === 'compact-checkpoint').length, 1);
    assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 1);
    const status = await ctx.penroDashboard.read(session.id);
    assert.equal(status.model, 'narrow');
    if (!legacyPressure) assert.equal(status.usableWindow, 112000 - 32768);
    assert.equal(status.counters.nativeCompactions, 1);
    assert.equal(status.counters.localCompactions, 0);
    console.log('PASS smaller model switch, one native summary, current prompt and route retained');
  }, randomUUID());
  if (!legacyPressure) {
    await run('create', async ({ ctx, session, agent, ask, model }) => {
      await ask('Short history. '.repeat(120), text('Recorded.'));
      agent.model.select({ provider: 'offline', model: 'narrow' });
      const result = await ask(latest, text('Short history still fits.'));
      assert.ok(includes(result, latest));
      assert.equal(model.requests.filter(r => r.purpose === 'compaction').length, 0);
      assert.equal((await ctx.penroDashboard.read(session.id)).usableWindow, 112000 - 32768);
      console.log('PASS smaller model switch below threshold, no summary');
    }, randomUUID());
    await run('create', async ({ ctx, session, ask }) => {
      await ask(evidence + ' old row'.repeat(500), text('Recorded.'));
      const { items } = await browse(ctx, session.id, { kind: 'groups' });
      const start = items.find(g => g.text?.includes(evidence));
      assert.ok(start);
      const replacement = e => e.type === 'user/message' && e.data.source?.kind === 'penro-loop' && e.data.source.replacementId;
      let denied = 0;
      const allow = ctx.on('session/before-append', (s, e) => {
        if (s === session && replacement(e)) {
          denied++;
          return Error('Synthetic rejection');
        }
      });
      try {
        const result = await ask(latest, call('denied-edit', { action: 'replace', changes: [
          { start_id: start.id, text: summary },
        ] }), text('Continuing.'));
        assert.ok(includes(result, latest));
        await ask('Still blocked.', text('Waiting.'));
        assert.ok(denied >= 2);
        assert.equal((await session.readEvents()).filter(replacement).length, 0);
        assert.ok(includes(session.deriveMessages(), evidence));
        assert.equal((await ctx.penroDashboard.read(session.id)).pending, true);
      } finally { await allow(); }
      const resumed = await ask('Approved now.', text('Done.'));
      assert.ok(includes(resumed, summary) && includes(resumed, latest));
      await ask('No duplicate.', text('Done.'));
      assert.equal((await session.readEvents()).filter(replacement).length, 1);
      assert.equal((await ctx.penroDashboard.read(session.id)).pending, false);
      console.log('PASS repeated before-append veto, original retained, exactly one retry committed');
    }, randomUUID());
  }
  await run('create', async ({ ctx, session, ask }) => {
    const marker = `memory-${randomUUID()}`;
    const addMemory = ctx.on('agent/pre-step', async (_, next) => {
      const decision = await next();
      if (decision.kind !== 'enter') return decision;
      return { ...decision, messages: [...decision.messages, createUserMessage({
        source: { kind: 'stillwater-memory-context', form: 'recall' }, content: [text(marker)],
      })] };
    }, { prepend: true });
    try { await ask('Earlier work. '.repeat(320), text('Early answer.')); } finally { await addMemory(); }
    await ask('Second item.', text('Second answer.'));
    const groups = await browse(ctx, session.id, { kind: 'groups' });
    const start = groups.items.find(g => g.text?.includes('Earlier work.'));
    const end = groups.items.find(g => g.text?.includes('Early answer.'));
    assert.ok(start && end && start.id !== end.id);
    const after = await ask(latest, call('anchor-edit', { action: 'replace', changes: [
      { start_id: start.id, end_id: end.id, text: 'Earlier work complete.' },
    ] }), text('Continued.'));
    assert.ok(includes(after, latest) && includes(after, 'Earlier work complete.'));
    assert.equal(after.filter(m => content(m).includes(marker)).length, 1);
    assert.ok(!readFileSync(join(storageRoot, session.id, 'history.txt'), 'utf8').includes(marker));
    assert.deepEqual(await ctx.penroSettings.get(), {});
    const controlled = await ctx.penroDashboard.control(session.id, { action: 'set-preset', preset: 'paper-v1' });
    assert.ok(controlled.ok);
    assert.equal((await ctx.penroDashboard.read(session.id)).preset, 'paper-v1');
    console.log('PASS Stillwater-format protected message across an edit, private settings and session policy');
  }, randomUUID());
} finally {
  rmSync(root, { recursive: true, force: true });
}
