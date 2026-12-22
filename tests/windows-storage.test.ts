import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { JournalFile } from '../src/journal-io.ts';
import { PenroLoop } from '../src/spi.ts';
import { session } from './session.ts';

test('journal recovery restores a missing final newline and discards only a torn UTF-8 suffix', t => {
  const file = join(session(t).workspace, 'history.jsonl');
  const prefix = '{"id":1}\n{"id":"第二条"}';
  writeFileSync(file, prefix);
  const journal = new JournalFile(file);
  journal.replay(() => {});
  assert.equal(readFileSync(file, 'utf8'), prefix + '\n');

  appendFileSync(file, Buffer.from('{"id":"📂').subarray(0, -1));
  const seen: unknown[] = [];
  journal.replay(event => seen.push(event));
  assert.deepEqual(seen, [{ id: 1 }, { id: '第二条' }]);
  journal.append({ id: 3 });
  assert.equal(readFileSync(file, 'utf8'), prefix + '\n{"id":3}\n');
});

function catalogText(directory: string, text: string | undefined, canonical?: string) {
  const ref = text?.match(/ → (.+\.md)\n<\/penro_directory>$/)?.[1];
  assert.ok(ref);
  assert.equal(dirname(normalize(ref)), join(directory, 'catalog'));
  if (canonical) assert.equal(normalize(ref), canonical);
  const rows = readFileSync(join(directory, 'history.txt'), 'utf8').split('\n');
  const spans = readFileSync(ref, 'utf8').matchAll(/history\.txt:(\d+)-(\d+)/g);
  return Array.from(spans, ([, start, end]) => rows.slice(+start - 1, +end).join('\n')).join('\n');
}

test('forked summary links resolve locally after tail repair, refold and restart', t => {
  const parent = session(t), child = session(t);
  const tokenEstimator = (s: string) => s.length;
  const options = { ...parent, tokenEstimator };
  const initial = new PenroLoop(options);
  const raw = [
    { id: 'u1', role: 'user', content: 'calendar cutoff = noon' },
    { id: 'f1', role: 'assistant', content: 'Table\n' + '📂段'.repeat(16000) + 'FINAL-END' },
    { id: 'u2', role: 'user', content: 'eligible quantity?' },
    { id: 'f2', role: 'assistant', content: '48 units on file' },
    { id: 'u3', role: 'user', content: 'closing?' },
  ];
  const [start, end, , removed] = initial.sync(raw);
  const [first] = initial.replace([{ start_id: start.id, end_id: end.id, text: 'cutoff table' }]).messages;
  assert.ok(first.evidence!.spans.length > 10);
  const [second] = initial.replace([{ start_id: first.id, text: 'base rule' }, { start_id: removed.id, text: null }]).messages;
  const truth = catalogText(parent.directory, second.text);
  assert.match(truth, /48 units on file/);
  assert.match(truth, /FINAL-END/);
  const log = join(parent.directory, 'history.jsonl'), txt = join(parent.directory, 'history.txt');
  const logBefore = readFileSync(log), full = readFileSync(txt);
  appendFileSync(log, '{"partial":');
  writeFileSync(txt, full.subarray(0, full.length - 33));
  const repaired = new PenroLoop(options);
  repaired.sync(raw);
  assert.deepEqual(readFileSync(log), logBefore);
  assert.deepEqual(readFileSync(txt), full);
  const fork = repaired.fork({ ...child, point: { commit: repaired.history().at(-1)! } });
  for (const nodes of [fork.view(), fork.at({ through: second.id }), [fork.historicalNode(second.id)!], fork.sync(raw)]) {
    // Compare the actual prefix and path. JSON stringification escapes Windows separators.
    assert.equal(nodes[0].evidence?.prefix, child.directory);
    assert.ok(!nodes.some(node => node.text?.includes(parent.directory)));
    assert.equal(catalogText(child.directory, nodes[0].text), truth);
  }
  assert.equal(fork.find([parent.directory]).length, 0);
  assert.ok(fork.find([child.directory]).length > 0);
  const [local] = fork.replace([{ start_id: second.id, text: 'local copy' }]).messages;
  assert.equal(catalogText(child.directory, local.text), truth);
  const reopened = new PenroLoop({ ...child, tokenEstimator });
  assert.equal(catalogText(child.directory, reopened.view()[0].text), truth);
  assert.ok(reopened.recover(local.id).some(message => message.id === 'f1'));
  assert.equal(catalogText(parent.directory, repaired.view()[0].text), truth);
});

// Interrupt the real process before the immutable page is linked. Match the directory
// using the host's path rules, even when the human-readable reference uses slashes.
const partialWriter = `
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  import { dirname, join } from 'node:path';
  const [moduleUrl, serialized, id] = process.argv.slice(1);
  const options = JSON.parse(serialized);
  const write = fs.writeFileSync;
  fs.writeFileSync = function (file, body, flags) {
    if (typeof file === 'string' && dirname(file) === join(options.directory, 'catalog') && file.endsWith('.tmp')) {
      write(file, Buffer.from(body).subarray(0, 16), flags);
      process.exit(71);
    }
    return write(file, body, flags);
  };
  syncBuiltinESMExports();
  const { PenroLoop } = await import(moduleUrl);
  new PenroLoop({ ...options, tokenEstimator: s => s.length }).replace([{ start_id: id, text: 'prepared' }]);
`;

test('a process exiting after 16 bytes of a catalog page leaves a retryable fold on any platform', t => {
  const fixture = session(t);
  const options = { ...fixture, tokenEstimator: (s: string) => s.length };
  const [a, b] = new PenroLoop(options).sync(['first', 'second'].map(id => ({
    id, role: 'assistant', content: (id + ' ').repeat(14000),
  })));
  const catalog = join(fixture.directory, 'catalog');
  const canonical = join(catalog, 'x000003.md');
  const journal = join(fixture.directory, 'history.jsonl');
  const before = readFileSync(journal);
  const child = spawnSync(process.execPath, [
    '--input-type=module', '-e', partialWriter, new URL('../src/spi.ts', import.meta.url).href,
    JSON.stringify(fixture), a.id,
  ], { stdio: 'inherit' });
  assert.ifError(child.error);
  assert.equal(child.status, 71);
  assert.equal(existsSync(canonical), false);
  const partial = readdirSync(catalog).filter(name => name.endsWith('.tmp'));
  assert.equal(partial.length, 1);
  assert.equal(readFileSync(join(catalog, partial[0])).length, 16);
  assert.deepEqual(readFileSync(journal), before);

  const reopened = new PenroLoop(options);
  assert.deepEqual(reopened.view().map(node => node.id), [a.id, b.id]);
  const [summary] = reopened.replace([{ start_id: a.id, text: 'completed' }]).messages;
  const body = catalogText(fixture.directory, summary.text, canonical);
  assert.match(body, /first first/);
  assert.doesNotMatch(body, /second second/);
  assert.equal(new PenroLoop(options).view()[0].text, summary.text);
});
