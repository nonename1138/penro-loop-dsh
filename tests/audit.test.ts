/*! Modified in the independent DSH Desktop edition (v1.2.0): generated-history audit regression coverage. */
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { session } from './session.ts';

function fixture(t: TestContext) {
  const { workspace } = session(t);
  const root = join(workspace, 'package');
  mkdirSync(root);
  const write = (name: string, text: string) => writeFileSync(join(root, name), text);
  write('entry.js', '');
  mkdirSync(join(root, 'skills'));
  const manifest = {
    files: ['entry.js', 'skills'],
    exports: { '.': './entry.js' },
    pi: { extensions: ['./entry.js'], skills: ['./skills'] },
  };
  write('package.json', JSON.stringify(manifest));
  write('package-lock.json', JSON.stringify({ packages: { '': {} } }));
  function run(history = '', args: string[] = [], terms?: string) {
    return spawnSync('python3', ['-B', '-c', `
import sys
from pathlib import Path
from scripts import security_audit as audit
audit.ROOT = Path(sys.argv[1]).resolve()
audit.git = lambda *args: "false" if args[0] == "rev-parse" else "" if args[0] in ("ls-files", "rev-list") else sys.argv[2]
sys.exit(audit.main(sys.argv[3:]))
`, root, history, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PENRO_AUDIT_DENYLIST_FILE: terms },
    });
  }
  return { root, workspace, run, write, manifest };
}

test('generic leaks are flagged in files and history without echoing values', (t) => {
  const { root, workspace, run, write } = fixture(t);
  const clean = '123+person@users.noreply.github.com person@example.com';
  write('clean', clean + '\n{"tokens":4173}');
  assert.equal(run(clean).status, 0);
  const samples = [
    'sk-' + 'A'.repeat(24),
    '-----BEGIN ' + 'PRIVATE KEY-----',
    ...['127', '10', '172.16', '172.31', '192.168', '100.64', '100.127'].map(
      (prefix) => prefix + (prefix.includes('.') ? '.1.2' : '.0.1.2'),
    ),
    ...[4173, 18000, 18999, 8080, 7890, 1080, 11434].map((port) => 'host:' + port),
    ...['Users', 'home'].map((dir) => '/' + dir + '/person/test'),
    'person@' + 'private.invalid',
    'h3Tt9Lw8' + '1VqUAnZ5fG' + 'yEmzC2jXlP467bR',
  ];
  write('leaks', samples.join('\n'));
  if (process.platform === 'win32') {
    // Exercise a real dangling directory junction without changing symlink privileges.
    const target = join(workspace, 'missing');
    mkdirSync(target);
    symlinkSync(target, join(root, 'link'), 'junction');
    rmdirSync(target);
  } else symlinkSync('missing', join(root, 'link'));
  write('.env', '');
  const result = run(samples.map((s) => '+' + s).join('\n') + '\nnew file mode 120000');
  assert.equal(result.status, 1);
  samples.forEach((sample, i) => {
    assert.ok(result.stderr.includes('leaks:' + (i + 1) + ' ['), result.stderr);
    assert.ok(result.stderr.includes('history:' + (i + 1) + ' ['), result.stderr);
    assert.ok(!result.stderr.includes(sample));
  });
  assert.match(result.stderr, /link \[symlink\]/);
  assert.match(result.stderr, /\[artifact\]/);
  assert.match(result.stderr, /history:\d+ \[symlink\]/);
});

test('the publication walk reports directory aliases once and excludes their descendants', t => {
  const { root, run, write, manifest } = fixture(t);
  const dir = join(root, 'skills');
  writeFileSync(join(dir, 'example.js'), '');
  symlinkSync(dir, join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  write('package.json', JSON.stringify({ ...manifest, exports: { '.': './alias/example.js' } }));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /alias \[symlink\]/);
  assert.match(result.stderr, /package\.json \[exports\]/);
  // The target is an ordinary in-tree fixture. Only its real path is visited.
  const iteration = spawnSync('python3', ['-B', '-c',
    'import sys;from pathlib import Path;from scripts import security_audit as a;'
    + 'a.ROOT=Path(sys.argv[1]);print(*[p.relative_to(a.ROOT).as_posix() for p,_ in a.working_paths(set())],sep=chr(10))',
    root], { encoding: 'utf8' });
  assert.equal(iteration.status, 0);
  assert.ok(iteration.stdout.split(/\r?\n/).includes('skills/example.js'));
  assert.ok(!iteration.stdout.split(/\r?\n/).includes('alias/example.js'));
});

test('external terms support CLI and environment, reject local files and redact matches', (t) => {
  const { root, workspace, write, run } = fixture(t);
  const path = join(workspace, 'terms');
  writeFileSync(path, 'literal:forbidden-codename-test.1\nsynthetic-[0-9]+\n');
  write('sample', 'forbidden-codename-testX1');
  assert.equal(run('', ['--extra-terms', path]).status, 0);
  write('sample', 'forbidden-codename-test.1');
  for (const result of [run('+synthetic-42', ['--extra-terms', path]), run('+synthetic-42', [], path)]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /sample:1 \[extra term\]/);
    assert.match(result.stderr, /history:1 \[extra term\]/);
    assert.doesNotMatch(result.stderr, /forbidden|synthetic/);
  }
  assert.equal(run('', ['--extra-terms', join(root, 'sample')]).status, 2);
  writeFileSync(path, '[invalid');
  assert.equal(run('', [], path).status, 2);
});

test('publication checks validate both manifests and nested registry sources', (t) => {
  const { run, write, manifest } = fixture(t);
  const dependencies = { '@earendil-works/pi-ai': '*' };
  write('package.json', JSON.stringify({
    ...manifest, dependencies, pi: {}, files: ['missing'], exports: { '.': { import: './missing' } },
  }));
  write('package-lock.json', JSON.stringify({
    packages: { '': { dependencies }, other: { resolved: 'https://registry.npmjs.org.invalid/pkg' } },
  }));
  const result = run();
  assert.equal(result.status, 1);
  for (const name of ['package.json', 'package-lock.json'])
    assert.ok(result.stderr.includes(name + ' [host dependency]'));
  for (const category of ['pi manifest', 'files', 'exports', 'registry'])
    assert.ok(result.stderr.includes('[' + category + ']'));
});

test('git commit attribution emails are allowed while code emails and denylist terms still fail', (t) => {
  const { root, workspace } = fixture(t);
  const contributor = 'contributor@' + 'external-mail.invalid';
  const git = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const res = spawnSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    assert.equal(res.status, 0, res.stderr);
  };
  const audit = (args: string[] = []) =>
    spawnSync('python3', ['-B', '-c', `
import sys
from pathlib import Path
from scripts import security_audit as audit
audit.ROOT = Path(sys.argv[1]).resolve()
sys.exit(audit.main(sys.argv[2:]))
`, root, ...args], { encoding: 'utf8' });

  git(['init', '-q']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'External contributor commit\n\nCo-authored-by: Partner <' + contributor + '>'], {
    GIT_AUTHOR_NAME: 'External Contributor',
    GIT_AUTHOR_EMAIL: contributor,
    GIT_COMMITTER_NAME: 'External Contributor',
    GIT_COMMITTER_EMAIL: contributor,
  });
  assert.equal(audit().status, 0);

  const terms = join(workspace, 'terms');
  writeFileSync(terms, 'literal:' + 'external-mail.invalid\n');
  const blocked = audit(['--extra-terms', terms]);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /history:1 \[extra term\]/);
  assert.ok(!blocked.stderr.includes('external-mail'));

  writeFileSync(join(root, 'entry.js'), '// ' + contributor + '\n');
  const leaked = audit();
  assert.equal(leaked.status, 1);
  assert.match(leaked.stderr, /entry\.js:1 \[identity\]/);
});

// These are real disposable Git graphs rather than mocked history text.
function generatedFixture(t: TestContext) {
  const { root, workspace, write } = fixture(t);
  const git = (...args: string[]) => {
    const res = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout.trim();
  };
  let fixturePolicyDigest = '';
  const audit = (...args: string[]) => spawnSync('python3', ['-B', '-c', [
    'import sys',
    'from pathlib import Path',
    'from scripts import security_audit as audit',
    'audit.ROOT = Path(sys.argv[1]).resolve()',
    'audit.reviewed_manifest_sha256 = sys.argv[2]',
    'sys.exit(audit.main(sys.argv[3:]))',
  ].join('\n'), root, fixturePolicyDigest, ...args], { encoding: 'utf8' });
  const chunks = (x: string) => x.match(/.{8}/g)!;
  const digest = (x: string) => createHash('sha256').update(x).digest('hex');
  const generated = "export const value = 'reviewed-fixture-marker';\n";
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test contributor');
  git('config', 'user.email', 'test@example.com');
  mkdirSync(join(root, 'src'));
  write('src/entry.ts', generated);
  write('skills/readme.md', '# Synthetic fixture\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'reviewed');
  mkdirSync(join(root, 'dist', 'src'), { recursive: true });
  write('dist/src/entry.js', generated);
  git('add', 'dist');
  git('commit', '-qm', 'reviewed compile');
  const donor = git('rev-parse', 'HEAD');
  const blob = git('rev-parse', 'HEAD:dist/src/entry.js');
  const doc = { schema: 1, reviewed: [{
    commit: chunks(donor), parent: chunks(base),
    distTree: chunks(git('rev-parse', 'HEAD:dist')),
    permitExactMergeReplay: true,
    paths: [['dist/src/entry.js', '000000', chunks('0'.repeat(40)), null, chunks(blob), chunks(digest(generated))]],
  }] };
  mkdirSync(join(root, 'scripts'));
  const manifest = () => write('scripts/approved_generated_history.json', JSON.stringify(doc, null, 1));
  manifest();
  fixturePolicyDigest = digest(JSON.stringify(doc, null, 1));
  git('add', 'scripts');
  git('commit', '-qm', 'precise history review');
  return { root, workspace, git, audit, write, base, donor, doc, manifest, generated };
}

test('reviewed generated transitions and only an exact provenance-preserving PR merge are allowed', t => {
  const { git, audit, workspace } = generatedFixture(t);
  assert.equal(audit().status, 0, audit().stderr);
  const terms = join(workspace, 'deny');
  writeFileSync(terms, 'literal:reviewed-fixture-marker\n');
  const denied = audit('--extra-terms', terms);
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /history:\d+ \[extra term\]/);
  assert.doesNotMatch(denied.stderr, /reviewed-fixture-marker/);
  git('checkout', '-q', 'main');
  git('merge', '--no-ff', 'reviewed', '-m', 'reviewed PR');
  assert.equal(audit().status, 0, audit().stderr);
});

test('an approved blob at a new path or in a new non-merge commit is not a review', t => {
  const { git, audit, write, generated } = generatedFixture(t);
  write('dist/src/copy with space.js', generated);
  write('dist/src/样本-audit.js', generated);
  git('add', 'dist');
  git('commit', '-qm', 'new unknown path');
  let checked = audit();
  assert.equal(checked.status, 1);
  assert.match(checked.stderr, /history-generated:.*\[artifact\]/);
  write('dist/src/entry.js', generated + '// change\n');
  git('add', 'dist');
  git('commit', '-qm', 'unreviewed byte change');
  write('dist/src/entry.js', generated);
  git('add', 'dist');
  git('commit', '-qm', 'same content in a new commit');
  checked = audit();
  assert.equal(checked.status, 1);
  assert.match(checked.stderr, /history-generated:.*\[artifact\]/);
});

test('tampered manifest and non-exact merge conflict resolution fail closed', t => {
  const { git, audit, write, doc, manifest, generated } = generatedFixture(t);
  const oldEntry = doc.reviewed[0].paths[0][4] as string[];
  const prior = oldEntry[0];
  oldEntry[0] = '12345678';
  manifest();
  assert.equal(audit().status, 1);
  assert.match(audit().stderr, /history-generated verification failed \[artifact\]/);
  oldEntry[0] = prior;
  manifest();
  assert.equal(audit().status, 0, audit().stderr);
  git('checkout', '-q', 'main');
  git('merge', '--no-ff', '--no-commit', 'reviewed');
  write('dist/src/entry.js', generated + '// conflict resolution changed output\n');
  git('add', 'dist');
  git('commit', '-qm', 'not identical generated merge');
  const blocked = audit();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /history-generated:.*\[artifact\]/);
});

test('an approved generated file never disables content checks or non-generated paths', t => {
  const { git, audit, write } = generatedFixture(t);
  write('dist/src/entry.js', 'sk-' + 'Z'.repeat(24));
  write('dist/src/.env', 'synthetic fixture\n');
  git('add', 'dist');
  git('commit', '-qm', 'unknown generated content and forbidden file');
  git('rm', 'dist/src/.env');
  write('dist/src/entry.js', 'export const clean = true;\n');
  git('add', 'dist');
  git('commit', '-qm', 'remove fixtures');
  const blocked = audit();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /\[credential\]/);
  assert.match(blocked.stderr, /\[artifact\]/);
  assert.doesNotMatch(blocked.stderr, new RegExp('sk-' + 'Z'.repeat(24)));
});

test('a detached HEAD and new approved-manifest entries are not silently omitted', t => {
  const { git, audit, write, generated, doc, manifest } = generatedFixture(t);
  git('checkout', '-q', '--detach', 'HEAD');
  write('dist/src/new-file.js', generated);
  git('add', 'dist');
  git('commit', '-qm', 'unreferenced new generated change');
  const detached = audit();
  assert.equal(detached.status, 1);
  assert.match(detached.stderr, /history-generated:.*\[artifact\]/);
  doc.reviewed.push(doc.reviewed[0]);
  manifest();
  const mutated = audit();
  assert.equal(mutated.status, 1);
  assert.match(mutated.stderr, /history-generated verification failed \[artifact\]/);
});
