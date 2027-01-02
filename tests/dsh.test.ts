import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { session as tmpSession } from './session.ts';
import { createDshPlugin, observeUsage, publicMessage } from '../integrations/dsh.ts';
import type { PenroLoop } from '../src/spi.ts';

type AnyObj = Record<string, any>;

/** Minimal faithful DSH v0.3 Session enforcing surfaceOp, sourceEventSeqs, and non-reentrant append. */
class FakeDshSession {
  readonly id: string;
  readonly header: { id: string; cwd: string };
  private readonly events: AnyObj[] = [];
  private surfaceNodes: number[] = [];
  private publishing = false;
  private reqContext: AnyObj | undefined;
  private readonly onAppend: (session: FakeDshSession, event: AnyObj) => void;

  constructor(
    id: string,
    cwd: string,
    onAppend: (session: FakeDshSession, event: AnyObj) => void,
    contextWindow = 128000,
    model = 'gpt-6-astra',
  ) {
    this.id = id;
    this.header = { id, cwd };
    this.onAppend = onAppend;
    this.reqContext = { provider: 'mock', model, contextWindow };
  }

  get surface() {
    return { nodes: [...this.surfaceNodes] };
  }

  requestContext() {
    return this.reqContext;
  }

  requestHeader() {
    return this.reqContext ? { config: { provider: this.reqContext.provider, model: this.reqContext.model } } : undefined;
  }

  async readEvents() {
    return [...this.events];
  }

  snapshotEvents() {
    return [...this.events];
  }

  append(type: string, data: AnyObj, opts?: AnyObj) {
    if (this.publishing) throw new Error('Reentrant session.append() is prohibited during publication');
    if (type === 'developer/message') {
      throw new Error('SessionFormatError: developer/message does not match an open turn and step');
    }
    const seq = this.events.length;
    const event: AnyObj = { seq, time: Date.now(), type, data, ...(opts ?? {}) };
    if (opts?.surfaceOp === 'append') {
      this.surfaceNodes.push(seq);
    } else if (opts?.surfaceOp?.op === 'replace') {
      const { startSeq, endSeq } = opts.surfaceOp;
      const sIdx = this.surfaceNodes.indexOf(startSeq);
      const eIdx = this.surfaceNodes.indexOf(endSeq);
      if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) {
        throw new Error(`Invalid surfaceOp replace [${startSeq}..${endSeq}]`);
      }
      const shadowed = this.surfaceNodes.slice(sIdx, eIdx + 1);
      const sources: number[] = opts.sourceEventSeqs ?? [];
      for (const s of shadowed) {
        if (!sources.includes(s)) throw new Error(`sourceEventSeqs missing shadowed seq ${s}`);
      }
      this.surfaceNodes.splice(sIdx, shadowed.length, seq);
    }
    this.events.push(event);
    this.publishing = true;
    try {
      this.onAppend(this, event);
    } finally {
      this.publishing = false;
    }
    return event;
  }

  deriveMessages(): AnyObj[] {
    const out: AnyObj[] = [];
    for (const seq of this.surfaceNodes) {
      const ev = this.events[seq];
      if (!ev) continue;
      if (ev.type === 'user/message') {
        out.push(ev.data);
      } else if (ev.type === 'system/message' || ev.type === 'developer/message' || ev.type === 'assistant/message') {
        if (ev.data.message.content.length > 0) out.push(ev.data.message);
      } else if (ev.type === 'tool/result') {
        out.push(ev.data.message);
      }
    }
    return out;
  }

  get rawEventCount() {
    return this.events.length;
  }
}

function createFakeCordis() {
  const listeners = new Map<string, Array<(...args: any[]) => any>>();
  const sections: AnyObj[] = [];
  const tools = new Map<string, AnyObj>();
  const commands = new Map<string, AnyObj>();

  const ctx: AnyObj = {
    on(event: string, fn: (...args: any[]) => any) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
    },
    inject(_deps: string[], fn: (c: AnyObj) => void) {
      fn(ctx);
    },
    systemPrompt: {
      section(def: AnyObj) {
        sections.push(def);
        return () => {};
      },
    },
    tools: {
      register(def: AnyObj) {
        tools.set(def.name, def);
        return () => tools.delete(def.name);
      },
    },
    commands: {
      register(def: AnyObj) {
        commands.set(def.name, def);
        return () => commands.delete(def.name);
      },
    },
  };

  async function emit(event: string, ...args: any[]) {
    for (const fn of listeners.get(event) ?? []) await fn(...args);
  }

  function emitSync(event: string, ...args: any[]) {
    for (const fn of listeners.get(event) ?? []) fn(...args);
  }

  async function runPreStep(agent: AnyObj, messages: AnyObj[], turn = 1, step = 1) {
    const list = listeners.get('agent/pre-step') ?? [];
    let idx = 0;
    const next = async (): Promise<AnyObj> => {
      if (idx < list.length) {
        const fn = list[idx++];
        return fn({ agent, messages, turn, step, modelSelection: { provider: 'mock', model: 'gpt-6-astra' } }, next);
      }
      return { kind: 'enter', messages };
    };
    const decision = await next();
    if (decision.kind === 'enter') {
      for (const msg of decision.messages) {
        agent.session.append('user/message', msg, { surfaceOp: 'append' });
      }
    }
    return decision;
  }

  async function runPostExecute(exec: AnyObj, result: AnyObj) {
    const list = listeners.get('tools/post-execute') ?? [];
    let idx = 0;
    const next = async (): Promise<AnyObj> => {
      if (idx < list.length) {
        const fn = list[idx++];
        return fn(exec, result, next);
      }
      return { kind: 'accept' };
    };
    return next();
  }

  return { ctx, sections, tools, commands, emit, emitSync, runPreStep, runPostExecute };
}

function userMsg(text: string): AnyObj {
  return { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } };
}

function assistantMsg(content: AnyObj[]): AnyObj {
  return { id: randomUUID(), role: 'assistant', content, source: { kind: 'model', provider: 'mock', model: 'gpt-6-astra' } };
}

function toolResultMsg(toolCallId: string, text: string, isError = false): AnyObj {
  return {
    id: randomUUID(),
    role: 'tool',
    toolCallId,
    isError,
    content: [{ type: 'text', text }],
    source: { kind: 'tool', callId: toolCallId },
  };
}

test('program outcomes are bound to a successful parent, child and owning session', async t => {
  const o = tmpSession(t), h = createFakeCordis();
  const cores = new Map<string, PenroLoop>();
  createDshPlugin({ dshHome: o.directory, onCore: (core, id) => cores.set(id, core) }).apply(h.ctx);
  async function open(id: string) {
    const session = new FakeDshSession(id, o.workspace, (s, e) => h.emitSync('session/event', s, e));
    const agent = { session };
    await h.emit('agent/created', { agent });
    const core = cores.get(id)!;
    const file = core.maybeOffloadToolOutput({ toolName: 'bash', text: 'abc\n'.repeat(55000) })!.file;
    return { agent, file, count: () => core.status().offload_reread_count };
  }
  const a = await open('one'), b = await open('two');
  assert.notEqual(a.file, b.file);
  async function dispatch(path: string, options: { childError?: boolean; parentError?: boolean; other?: boolean } = {}) {
    const parent = { name: 'run_code', agent: a.agent, token: Symbol() };
    const child = { name: 'read', agent: options.other ? b.agent : a.agent, token: Symbol(), parent };
    await h.emit('tools/pre-execute', parent, async () => ({}));
    await h.emit('tools/pre-execute', child, async () => ({}));
    await h.emit('tools/result', child, { isError: options.childError, value: { path } });
    await h.emit('tools/result', parent, { isError: options.parentError });
  }
  await dispatch(a.file, { childError: true });
  await dispatch(a.file, { parentError: true });
  await dispatch(b.file);
  await dispatch(b.file, { other: true });
  assert.deepEqual([a.count(), b.count()], [0, 0]);
  await dispatch(a.file);
  await dispatch(a.file);
  assert.deepEqual([a.count(), b.count()], [1, 0]);
});

// Exercise the bridge through the same status tool that exposes the effective budget.
test('DSH runtime versions select the correct pressure threshold and preserve explicit budgets', async t => {
  const { workspace, directory } = tmpSession(t);
  const current = '0.4.1-alpha.2';
  async function budget(runtimeVersion: string | undefined, contextWindow = 131072,
    overrides: { reserveTokens?: number; usableWindow?: number } = {}, maxTokens?: number) {
    const h = createFakeCordis();
    h.ctx.get = (key: string) => key === 'profileContext' ? { runtimeVersion } : undefined;
    createDshPlugin({ dshHome: directory, ...overrides }).apply(h.ctx);
    const session = new FakeDshSession(randomUUID(), workspace, () => {}, contextWindow);
    const header = session.requestHeader()!;
    session.requestHeader = () => ({ config: { ...header.config, maxTokens } });
    const agent = { session };
    await h.emit('agent/created', { agent });
    const result = await h.tools.get('penro_context')!.execute({ action: 'status' }, { agent, callId: 'budget' });
    return JSON.parse(result.text).usableWindow;
  }
  for (const version of ['0.4.0-alpha.2', '0.4.0-rc.1', current])
    assert.equal(await budget(version), 98304, version);
  for (const version of ['0.4.0-alpha.1', '0.4.1-alpha.20', undefined])
    assert.equal(await budget(version), 49536, String(version));
  assert.equal(await budget(current, 512000), 460800);
  assert.equal(await budget(current, 65536), 32768);
  assert.equal(await budget(current, 32768, {}, 4096), 28672);
  assert.equal(await budget(current, 131072, {}, 48000), 98304);
  assert.equal(await budget(current, 131072, { reserveTokens: 8192 }), 57344);
  assert.equal(await budget(current, 131072, { reserveTokens: 8192, usableWindow: 70000 }), 70000);
});

test('DSH lifecycle: surfaceOp replacement, deletion, usage accounting, and uninstall survival', async (t) => {
  const { workspace, directory } = tmpSession(t);
  const { ctx, sections, tools, emit, emitSync, runPreStep } = createFakeCordis();
  let capturedCore: PenroLoop | undefined;
  const plugin = createDshPlugin({
    dshHome: directory,
    onCore: (core) => {
      capturedCore = core;
    },
  });
  plugin.apply(ctx);

  const session = new FakeDshSession('dsh-sess-1', workspace, (s, ev) => emitSync('session/event', s, ev));
  const agent = { session, options: { provider: 'mock', model: 'gpt-6-astra' } };
  await emit('agent/created', { agent, source: 'startup' });
  assert.ok(capturedCore, 'core should be created on agent/created');

  // Seed system message + two completed turns
  session.append(
    'system/message',
    { turn: 0, step: 0, message: { id: randomUUID(), role: 'system', content: [{ type: 'text', text: 'You are DSH.' }], source: { kind: 'system-prompt' } } },
    { surfaceOp: 'append' },
  );
  await runPreStep(agent, [userMsg('Investigate the parser bug.')], 1, 1);
  session.append(
    'assistant/message',
    {
      turn: 1,
      step: 1,
      message: assistantMsg([{ type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"command":"cat log.txt"}' }]),
      usage: { inputTokens: 1000, cacheReadTokens: 9000, cacheWriteTokens: 500, outputTokens: 200 },
    },
    { surfaceOp: 'append' },
  );
  // Verify disjoint DSH TokenUsage maps to total input (1000 + 9000 + 500 = 10500, cached = 9000)
  assert.equal(capturedCore!.status().input, 10500);
  assert.equal(capturedCore!.status().lastCached, 9000);

  session.append(
    'tool/result',
    { turn: 1, step: 1, message: toolResultMsg('c1', 'Parser fails on empty CSV row 42.') },
    { surfaceOp: 'append' },
  );
  session.append(
    'assistant/message',
    { turn: 1, step: 2, message: assistantMsg([{ type: 'text', text: 'Found root cause on row 42.' }]) },
    { surfaceOp: 'append' },
  );
  await runPreStep(agent, [userMsg('Now fix it and add a test.')], 2, 1);

  // Check system prompt section includes Penro archive path
  const promptText = sections[0].text({ session });
  assert.match(promptText, /penro_context/);
  assert.match(promptText, /history\.txt/);

  // Model calls penro_context find
  const penroTool = tools.get('penro_context')!;
  assert.ok(penroTool);
  assert.equal(penroTool.isConcurrencySafe(), false);
  const findCallId = 'pc_find';
  session.append(
    'assistant/message',
    { turn: 2, step: 1, message: assistantMsg([{ type: 'tool-call', id: findCallId, name: 'penro_context', arguments: '{"action":"find","queries":["row 42"]}' }]) },
    { surfaceOp: 'append' },
  );
  const findOut = await penroTool.execute({ action: 'find', queries: ['row 42'] }, { callId: findCallId, agent });
  assert.equal(findOut.status, 'context_lookup');
  assert.match(findOut.text, /r00000/);
  session.append(
    'tool/result',
    { turn: 2, step: 1, message: toolResultMsg(findCallId, findOut.text) },
    { surfaceOp: 'append' },
  );

  // Model calls penro_context replace (folding Turn 1 and deleting the completed find call; self-call is auto-consumed into the receipt)
  // Also place a stale Penro compaction notice right before the replace call to verify it gets absorbed!
  session.append(
    'user/message',
    {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: 'STALE_NOTICE_BEFORE_REPLACE' }],
      source: { kind: 'penro-loop', form: 'notice', summary: 'Penro Loop compaction notice' },
    },
    { surfaceOp: 'append' },
  );
  const nodesBefore = capturedCore!.view();
  const firstId = nodesBefore[0].id;
  const secondId = nodesBefore[1].id;
  const findGroupId = nodesBefore.at(-1)!.id;
  const replaceCallId = 'pc_replace';
  const replaceChanges = [
    { start_id: firstId, end_id: secondId, text: 'Root cause identified: parser fails on empty CSV row 42.' },
    { start_id: findGroupId, text: null },
  ];
  session.append(
    'assistant/message',
    {
      turn: 2,
      step: 2,
      message: assistantMsg([
        {
          type: 'tool-call',
          id: replaceCallId,
          name: 'penro_context',
          arguments: JSON.stringify({
            action: 'replace',
            changes: replaceChanges,
          }),
        },
      ]),
    },
    { surfaceOp: 'append' },
  );
  const replaceOut = await penroTool.execute(
    {
      action: 'replace',
      changes: replaceChanges,
    },
    { callId: replaceCallId, agent },
  );
  assert.equal(replaceOut.status, 'replaced');
  // DSH logs tool/result after execute returns
  session.append(
    'tool/result',
    { turn: 2, step: 2, message: toolResultMsg(replaceCallId, replaceOut.text) },
    { surfaceOp: 'append' },
  );

  // Next step triggers agent/pre-step which commits surfaceOp replacements cleanly
  await runPreStep(agent, [], 2, 3);
  const derived = session.deriveMessages();

  // System prompt preserved at index 0, summary replaced [firstId..secondId], deletion emitted ZERO wire message, receipt appended at tail
  assert.equal(derived[0].role, 'system');
  assert.ok(derived.some((m) => m.role === 'user' && /<penro_summary/.test(m.content[0]?.text ?? '')));
  assert.ok(derived.some((m) => m.role === 'user' && /<penro_receipt>/.test(m.content[0]?.text ?? '')));
  // Self-consumed penro_context call, tool/result, and preceding stale notice must be shadowed off the live surface
  assert.ok(!derived.some((m) => m.role === 'tool' && m.toolCallId === replaceCallId));
  assert.ok(!derived.some((m) => m.role === 'assistant' && m.content.some((b: AnyObj) => b.id === replaceCallId)));
  assert.ok(!derived.some((m) => /STALE_NOTICE_BEFORE_REPLACE/.test(m.content[0]?.text ?? '')));
  // Original raw log remains append-only and intact
  assert.ok(session.rawEventCount > derived.length);
  // Plain-file archive on disk retains original evidence
  const archiveText = readFileSync(join(capturedCore!.archive, 'history.txt'), 'utf8');
  assert.match(archiveText, /empty CSV row 42/);

  // Simulate uninstalling Penro Loop: existing DSH surface keeps summaries intact and new turns continue natively
  await emit('agent/disposed', { agent });
  session.append('user/message', userMsg('Continuing natively after uninstall.'), { surfaceOp: 'append' });
  const afterUninstall = session.deriveMessages();
  assert.equal(afterUninstall.length, derived.length + 1);
  assert.ok(afterUninstall.some((m) => /<penro_summary/.test(m.content[0]?.text ?? '')));
  assert.equal(afterUninstall.at(-1)!.content[0].text, 'Continuing natively after uninstall.');
});

test('DSH retires old reminders on resume and retries only uncommitted replacements while frozen', async t => {
  const { directory, workspace } = tmpSession(t);
  const h = createFakeCordis();
  let core!: PenroLoop;
  createDshPlugin({ dshHome: directory, onCore: c => { core = c; } }).apply(h.ctx);
  const session = new FakeDshSession(randomUUID(), workspace, (s, e) => h.emitSync('session/event', s, e));
  const agent = { session };
  const legacy = { kind: 'penro-loop', form: 'notice' };
  const append = (message: AnyObj) => session.append('user/message', message, { surfaceOp: 'append' });
  const prompt = userMsg('question before upgrade');
  append(prompt);
  const old = append({ ...userMsg('old reminder'), source: legacy });
  const receipt = { ...userMsg('receipt'), source: { ...legacy, isReceipt: true } };
  append(receipt);
  const other = { ...userMsg('other'), source: { ...legacy, kind: 'stillwater-memory-context' } };
  append(other);
  const second = append({ ...userMsg('second reminder'), source: legacy });
  session.append('assistant/message', { turn: 1, step: 1, message: assistantMsg([{ type: 'text', text: 'old answer' }]) },
    { surfaceOp: 'append' });
  session.append('turn/end', { turn: 1 });
  await h.emit('agent/created', { agent });
  assert.match(JSON.stringify(core.view()), /old answer/);
  assert.doesNotMatch(JSON.stringify(core.view()), /reminder/);
  await h.commands.get('penro')!.handler({ agent, rawInput: 'freeze' });
  const original = session.append.bind(session);
  session.append = (type, data, opts) => {
    if (opts?.surfaceOp?.startSeq === second.seq) throw Error('synthetic expiry veto');
    return original(type, data, opts);
  };
  await assert.rejects(h.runPreStep(agent, []), /synthetic expiry veto/);
  session.append = original;
  await h.runPreStep(agent, [userMsg('continued')]);
  await h.runPreStep(agent, []);
  const events = session.snapshotEvents();
  assert.deepEqual(events.filter(e => e.surfaceOp?.op === 'replace').map(e => e.sourceEventSeqs), [[old.seq], [second.seq]]);
  const live = session.deriveMessages();
  assert.ok([prompt, receipt, other].every(message => live.includes(message)));
  assert.ok(!live.includes(old.data) && !live.includes(second.data));
  assert.equal(events[old.seq].data.content[0].text, 'old reminder');
});

test('DSH /penro freeze keeps existing summaries, suppresses notices/offloads/replaces, and persists across reload', async (t) => {
  const { workspace, directory } = tmpSession(t);
  const { ctx, sections, tools, commands, emit, emitSync, runPreStep, runPostExecute } = createFakeCordis();
  const plugin = createDshPlugin({ dshHome: directory, usableWindow: 4000 });
  plugin.apply(ctx);

  const session = new FakeDshSession('dsh-freeze-1', workspace, (s, ev) => emitSync('session/event', s, ev), 8000);
  const agent = { session, options: { provider: 'mock', model: 'gpt-6-astra' } };
  await emit('agent/created', { agent, source: 'startup' });

  const penroCmd = commands.get('penro')!;
  assert.ok(penroCmd);
  const statusBefore = await penroCmd.handler({ agent, rawInput: 'status' });
  assert.equal(statusBefore.kind, 'success');
  assert.match(statusBefore.text, /\(active\)/);

  const presetRes = await penroCmd.handler({ agent, rawInput: 'preset paper-v1' });
  assert.equal(presetRes.kind, 'success');
  assert.match(presetRes.text, /paper-v1/);

  // Freeze session
  const freezeRes = await penroCmd.handler({ agent, rawInput: 'freeze' });
  assert.equal(freezeRes.kind, 'success');
  assert.equal(sections[0].text({ session }), '');

  // Pre-step passes new messages through untouched without injecting any Penro notice
  session.append('user/message', userMsg('Big prior context ' + 'x'.repeat(12000)), { surfaceOp: 'append' });
  session.append(
    'assistant/message',
    {
      turn: 1,
      step: 1,
      message: assistantMsg([{ type: 'text', text: 'done' }]),
      usage: { inputTokens: 3900, outputTokens: 100 },
    },
    { surfaceOp: 'append' },
  );
  const decision = await runPreStep(agent, [userMsg('Next turn while frozen')], 2, 1);
  assert.equal(decision.messages.length, 1);
  assert.equal(decision.messages[0].content[0].text, 'Next turn while frozen');

  // Tool post-execute skips offloading while frozen
  const hugeOut = 'line\n'.repeat(4000);
  const postFrozen = await runPostExecute(
    { name: 'bash', arguments: { command: 'cat big.log' }, agent },
    { isError: false, content: [{ type: 'text', text: hugeOut }] },
  );
  assert.equal(postFrozen.content, undefined);

  // penro_context replace rejects while frozen
  const penroTool = tools.get('penro_context')!;
  await assert.rejects(
    () => penroTool.execute({ action: 'replace', changes: [{ start_id: 'r000001', text: 'x' }] }, { callId: 'c2', agent }),
    /frozen/i,
  );

  // Unfreeze and verify post-execute skips already-spilled DSH output but offloads raw huge bash output
  const unfreezeRes = await penroCmd.handler({ agent, rawInput: 'unfreeze' });
  assert.equal(unfreezeRes.kind, 'success');
  const skippedSpill = await runPostExecute(
    { name: 'bash', arguments: { command: 'cat big.log' }, agent },
    { isError: false, content: [{ type: 'text', text: hugeOut + '\nFull output saved to: /tmp/spill.txt' }] },
  );
  assert.equal(skippedSpill.content, undefined);

  const offloaded = await runPostExecute(
    { name: 'bash', arguments: { command: 'cat big.log' }, agent },
    { isError: false, content: [{ type: 'text', text: hugeOut }] },
  );
  assert.ok(offloaded.content?.[0]?.text, 'large bash output should be offloaded once unfrozen');
  assert.ok(offloaded.content[0].text.length < hugeOut.length);
});

test('DSH native compaction checkpoint and publicMessage translation', async (t) => {
  const { workspace, directory } = tmpSession(t);
  const { ctx, emit, emitSync } = createFakeCordis();
  let capturedCore: PenroLoop | undefined;
  createDshPlugin({ dshHome: directory, onCore: (c) => { capturedCore = c; } }).apply(ctx);

  const session = new FakeDshSession('dsh-native-1', workspace, (s, ev) => emitSync('session/event', s, ev));
  const agent = { session, options: { provider: 'mock', model: 'gpt-6-astra' } };
  await emit('agent/created', { agent, source: 'startup' });

  const u1 = session.append('user/message', userMsg('Early prompt'), { surfaceOp: 'append' });
  const a1 = session.append(
    'assistant/message',
    { turn: 1, step: 1, message: assistantMsg([{ type: 'reasoning', text: 'hmm' }, { type: 'text', text: 'Early answer' }]) },
    { surfaceOp: 'append' },
  );
  const translated = publicMessage(a1.data.message, capturedCore!);
  assert.ok(Array.isArray(translated.content));
  assert.equal((translated.content as AnyObj[])[0].type, 'thinking');

  // Native dsh-compaction-basic commits a surfaceOp replacement checkpoint
  const checkpoint = session.append(
    'user/message',
    {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: 'Native compaction summary' }],
      source: { kind: 'compaction', compactionId: 'cmp_1' },
    },
    {
      surfaceOp: { op: 'replace', startSeq: u1.seq, endSeq: a1.seq },
      sourceEventSeqs: [u1.seq, a1.seq],
    },
  );
  emitSync('session/event',session,checkpoint);
  assert.equal(capturedCore!.status().native_compaction_count, 1);

  // observeUsage ignores malformed/negative payloads safely
  assert.equal(observeUsage(capturedCore!, undefined), false);
  assert.equal(observeUsage(capturedCore!, { inputTokens: -1, outputTokens: 10 }), false);
});

test('DSH protected host bootstrap anchors stay untouched on surface replacement and skip host-truncated reads', async (t) => {
  const { workspace, directory } = tmpSession(t);
  const { ctx, tools, emit, emitSync, runPreStep, runPostExecute } = createFakeCordis();
  let capturedCore: PenroLoop | undefined;
  createDshPlugin({ dshHome: directory, onCore: (c) => { capturedCore = c; } }).apply(ctx);

  const session = new FakeDshSession('dsh-anchors-1', workspace, (s, ev) => emitSync('session/event', s, ev));
  const agent = { session, options: { provider: 'mock', model: 'gpt-6-astra' } };
  await emit('agent/created', { agent, source: 'startup' });

  session.append(
    'system/message',
    { turn: 0, step: 0, message: { id: randomUUID(), role: 'system', content: [{ type: 'text', text: 'DSH system' }], source: { kind: 'system-prompt' } } },
    { surfaceOp: 'append' },
  );
  // Turn 1 user prompt followed immediately by DSH bootstrap anchors (AGENTS.md, runtime-context, skill-catalog)
  const u1 = session.append('user/message', userMsg('Inspect service.log'), { surfaceOp: 'append' });
  const aInst = session.append(
    'user/message',
    { id: randomUUID(), role: 'user', content: [{ type: 'text', text: '<system-reminder>AGENTS.md</system-reminder>' }], source: { kind: 'agent-instructions', form: 'instructions' } },
    { surfaceOp: 'append' },
  );
  const rCtx = session.append(
    'user/message',
    { id: randomUUID(), role: 'user', content: [{ type: 'text', text: '<system-reminder>runtime</system-reminder>' }], source: { kind: 'runtime-context', form: 'snapshot', sections: [] } },
    { surfaceOp: 'append' },
  );
  const sCat = session.append(
    'user/message',
    { id: randomUUID(), role: 'user', content: [{ type: 'text', text: '<system-reminder>skills</system-reminder>' }], source: { kind: 'skill-catalog', form: 'catalog' } },
    { surfaceOp: 'append' },
  );
  session.append(
    'assistant/message',
    { turn: 1, step: 1, message: assistantMsg([{ type: 'tool-call', id: 'b1', name: 'bash', arguments: '{"command":"cat service.log"}' }]) },
    { surfaceOp: 'append' },
  );
  session.append(
    'tool/result',
    { turn: 1, step: 1, message: toolResultMsg('b1', 'ERROR SKU-7741') },
    { surfaceOp: 'append' },
  );
  session.append(
    'assistant/message',
    { turn: 1, step: 2, message: assistantMsg([{ type: 'text', text: 'Found SKU-7741.' }]) },
    { surfaceOp: 'append' },
  );
  await runPreStep(agent, [userMsg('Now condense Turn 1.')], 2, 1);

  // Protected host anchors must NOT appear as PenroLoop groups
  const penroTool = tools.get('penro_context')!;
  const before = capturedCore!.view();
  assert.ok(!before.some((n) => JSON.stringify(n.messages ?? '').includes('AGENTS.md')));
  assert.ok(!before.some((n) => JSON.stringify(n.messages ?? '').includes('skills')));

  const callId = 'pc_rep_anchor';
  const replaceChanges = [{ start_id: before[0].id, end_id: before[2].id, text: 'Turn 1: found SKU-7741.' }];
  session.append(
    'assistant/message',
    { turn: 2, step: 1, message: assistantMsg([{ type: 'tool-call', id: callId, name: 'penro_context', arguments: JSON.stringify({ action: 'replace', changes: replaceChanges }) }]) },
    { surfaceOp: 'append' },
  );
  const res = await penroTool.execute({ action: 'replace', changes: replaceChanges }, { callId, agent });
  session.append('tool/result', { turn: 2, step: 1, message: toolResultMsg(callId, res.text) }, { surfaceOp: 'append' });

  await runPreStep(agent, [], 2, 2);

  // All 3 DSH bootstrap anchors AND tiny u1 ahead of them stay untouched in place (zero prefix bust!)
  const surface = session.surface.nodes;
  assert.ok(surface.includes(u1.seq));
  assert.ok(surface.includes(aInst.seq));
  assert.ok(surface.includes(rCtx.seq));
  assert.ok(surface.includes(sCat.seq));
  assert.ok(session.deriveMessages().some((m) => /<penro_summary/.test(m.content[0]?.text ?? '')));

  // Next sync must NOT resurrect u1 as a duplicate unreplaced group (covered by summary!)
  await runPreStep(agent, [userMsg('Follow up')], 3, 1);
  const after = capturedCore!.view();
  assert.ok(!after.some((n) => n.id === before[0].id));
  assert.ok(after.some((n) => n.text?.includes('Turn 1: found SKU-7741.')));

  // Host-truncated read/bash outputs with <path> or omitted-lines hints are skipped by Penro offload
  const hugeHostTruncated = '<path>/tmp/service.log</path>\n' + 'x'.repeat(25000) + '\n[read this file directly for omitted lines.]';
  const post = await runPostExecute(
    { name: 'read', arguments: { file_path: 'service.log' }, agent },
    { isError: false, content: [{ type: 'text', text: hugeHostTruncated }] },
  );
  assert.equal(post.content, undefined);
});

test('restart and lost host acknowledgement reconcile a partial projection without repeating a write', async t => {
  const o=tmpSession(t), h=createFakeCordis();
  let core!: PenroLoop;
  createDshPlugin({dshHome:o.directory,onCore:c=>{core=c;}}).apply(h.ctx);
  const session=new FakeDshSession('outbox',o.workspace,(s,e)=>h.emitSync('session/event',s,e));
  const agent={session};
  await h.emit('agent/created',{agent});
  session.append('user/message',userMsg('Old detail retained in archive.'),{surfaceOp:'append'});
  session.append('assistant/message',{message:assistantMsg([{type:'text',text:'Completed stage one.'}])},{surfaceOp:'append'});
  await h.runPreStep(agent,[userMsg('Current constraint remains visible.')],2,1);
  const start=core.view()[0].id, callId='fold-one';
  const input={action:'replace',changes:[{start_id:start,text:'Stage one summary.'}]};
  session.append('assistant/message',{message:assistantMsg([{type:'tool-call', id:callId,name:'penro_context',arguments:JSON.stringify(input)}])},{surfaceOp:'append'});
  const penro=h.tools.get('penro_context')!;
  const accepted=await penro.execute(input,{agent,callId});
  assert.deepEqual(await penro.execute(input,{agent,callId}),accepted);
  const path=join(core.archive,'dsh-outbox-v1.json');
  const untouched=session.surface.nodes;
  await assert.rejects(h.runPreStep(agent,[],2,2),/missing tool\/result/);
  assert.deepEqual(session.surface.nodes, untouched); // planning failed before applying any operation

  // Last durable marker immediately after local acceptance but before queue publication.
  writeFileSync(path,JSON.stringify({schema:1,phase:'preparing',callId}));
  await h.emit('agent/disposed',{agent}); await h.emit('agent/created',{agent});
  session.append('tool/result',{message:toolResultMsg(callId,accepted.text)},{surfaceOp:'append'});
  const original=session.append.bind(session); let once=true;
  session.append=(type,data,opts)=>{
    const event=original(type,data,opts);
    if(once && data.source?.kind==='penro-loop') { once=false; throw Error('simulated lost host acknowledgement'); }
    return event;
  };
  await assert.rejects(h.runPreStep(agent,[],2,2),/lost host acknowledgement/);
  assert.equal(JSON.parse(readFileSync(path,'utf8')).phase,'sending');
  session.append=original;
  await h.emit('agent/disposed',{agent}); await h.emit('agent/created',{agent});
  await h.runPreStep(agent,[],2,2);
  assert.equal(existsSync(path),false);
  const msgs=session.deriveMessages();
  assert.equal(msgs.filter(m=>m.source?.replacementId).length,1);
  assert.equal(msgs.filter(m=>m.source?.isReceipt).length,1);
  assert.ok(msgs.some(m=>m.content[0]?.text==='Current constraint remains visible.'));
  assert.deepEqual(await penro.execute(input,{agent,callId}),accepted);
  assert.equal(core.history().length,1);
});

test('transient host history outage retries; concurrent waiters use one read', async t=>{
  const o=tmpSession(t), h=createFakeCordis();
  createDshPlugin({dshHome:o.directory}).apply(h.ctx);
  let attempts=0;
  const session={id:'retry',header:{cwd:o.workspace},readEvents:async()=>{
    attempts++;if(attempts===1) throw Error('offline');return [];
  }};
  const agent={session};
  await assert.rejects(h.emit('agent/created',{agent}),/offline/);
  await Promise.all([h.emit('agent/created',{agent}),h.emit('agent/created',{agent})]);
  assert.equal(attempts,2);
});

test('freeze file corruption never silently enables edits; duplicate assistant event billed once per live session',async t=>{
  const o=tmpSession(t), h=createFakeCordis();
  let core!: PenroLoop;
  createDshPlugin({dshHome:o.directory,onCore:c=>{core=c;}}).apply(h.ctx);
  const session=new FakeDshSession('frozen',o.workspace,(s,e)=>h.emitSync('session/event',s,e));
  const agent={session};await h.emit('agent/created',{agent});
  const event=session.append('assistant/message',{message:assistantMsg([{type:'text',text:'status'}]),
    usage:{inputTokens:12,outputTokens:3}},{surfaceOp:'append'});
  h.emitSync('session/event',session,event);
  assert.equal(core.status().requests,1);
  writeFileSync(join(core.archive,'dsh-state.json'),'{"frozen":');
  await h.emit('agent/disposed',{agent});await h.emit('agent/created',{agent});
  assert.equal(h.sections[0].text({session}),'');
});

test('DSH same raw ID: distinct committed events survive identical payload, replay, reopening and an edit beside a protected anchor', async t => {
  const o = tmpSession(t), h = createFakeCordis();
  let core!: PenroLoop;
  createDshPlugin({dshHome:o.directory,onCore:c=>{core=c}}).apply(h.ctx);
  const session = new FakeDshSession('reused',o.workspace,(s,e)=>h.emitSync('session/event',s,e));
  const agent = {session}; await h.emit('agent/created',{agent});
  const id = randomUUID(), committed = (text:string, source:AnyObj={kind:'user'}) =>
    session.append('user/message',{...userMsg(text),id,source},{surfaceOp:'append'});
  const one = committed('Different first.'); const anchor = committed('Protected',{kind:'stillwater-memory-context'});
  const two = committed('Repeated text.'); const three = committed('Repeated text.');
  h.emitSync('session/event',session,three); // replay same seq, not another user turn
  const latest = session.append('user/message',userMsg('Preserve current request.'),{surfaceOp:'append'});
  await h.runPreStep(agent,[]);
  const before = core.view(), raw = before.slice(0,3);
  assert.deepEqual(raw.map(n=>(n.messages![0].content as AnyObj[])[0].text),['Different first.','Repeated text.','Repeated text.']);
  assert.equal(new Set(raw.map(n=>n.messages![0].id)).size,3);
  assert.equal(raw[0].messages![0].id,id);
  await h.emit('agent/disposed',{agent}); await h.emit('agent/created',{agent});
  await h.runPreStep(agent,[]);
  assert.equal(JSON.stringify(core.view()),JSON.stringify(before));
  const input={action:'replace',changes:[{start_id:raw[1].id,end_id:raw[1].id,text:'Second occurrence only.'}]};
  const callId='single-reused-target';
  session.append('assistant/message',{message:assistantMsg([{type:'tool-call',id:callId,name:'penro_context',arguments:JSON.stringify(input)}])},{surfaceOp:'append'});
  const tool=h.tools.get('penro_context')!, accepted=await tool.execute(input,{agent,callId});
  // Result message shares the user's raw id; the result's dedicated call id is unaffected.
  session.append('tool/result',{message:{...toolResultMsg(callId,accepted.text),id}},{surfaceOp:'append'});
  await h.runPreStep(agent,[]);
  const visible=session.surface.nodes;
  for (const ev of [one,anchor,three,latest]) assert.ok(visible.includes(ev.seq));
  assert.ok(!visible.includes(two.seq));
  assert.deepEqual(await tool.execute(input,{agent,callId}),accepted);
  const snap=session.deriveMessages(); assert.equal(snap.filter(m=>m.source?.isReceipt).length,1);
  assert.equal(snap.filter(m=>m.source?.replacementId).length,1);
  // A pre-v2 edited journal with ambiguous prior events cannot establish the old selected ranges.
  // Never reinterpret it on reopen; preserve the original archive and host input.
  const marker=join(core.archive,'dsh-event-identity-v2.json');
  const {unlinkSync}=await import('node:fs');
  unlinkSync(marker); await h.emit('agent/disposed',{agent}); await h.emit('agent/created',{agent});
  await assert.rejects(tool.execute({action:'find',queries:['first']},{agent,callId:'read'}),/identity is ambiguous/);
  const status=JSON.parse((await tool.execute({action:'status'},{agent,callId:'status'})).text);
  assert.match(status.problem,/fresh archive root/);
  assert.equal(existsSync(marker),false);
  assert.deepEqual(session.deriveMessages(),snap);
});

test('outbox requires exact persisted message and intent, not an existing raw message id alone',async t=>{
  const o=tmpSession(t), h=createFakeCordis(); let core!: PenroLoop;
  createDshPlugin({dshHome:o.directory,onCore:c=>{core=c}}).apply(h.ctx);
  const session=new FakeDshSession('ack-collision',o.workspace,(s,e)=>h.emitSync('session/event',s,e));
  const agent={session};await h.emit('agent/created',{agent});
  const real=session.append('user/message',userMsg('Independent request'),{surfaceOp:'append'});
  const staged={...real.data,source:{kind:'penro-loop',form:'notice',isReceipt:true}};
  const path=join(core.archive,'dsh-outbox-v1.json');
  writeFileSync(path,JSON.stringify({schema:1,phase:'sending',callId:'staged',operations:[{message:staged,intent:{surfaceOp:'append'}}]}));
  await h.emit('agent/disposed',{agent}); await h.emit('agent/created',{agent});
  await assert.rejects(h.runPreStep(agent,[]),/identity is ambiguous/);
  assert.deepEqual(session.surface.nodes,[real.seq]); assert.ok(existsSync(path));
});
