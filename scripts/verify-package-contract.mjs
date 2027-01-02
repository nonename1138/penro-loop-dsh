/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
// Check a trusted, prebuilt local artifact without installing any component or calling a model.
// No arguments: pack the checkout offline, extract in a clean tmp directory, then check it.
// --package-dir <directory>: skip npm/tar and verify the actual extracted release package.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const checkout = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (!(args.length === 0 || (args.length === 2 && args[0] === '--package-dir')))
  throw Error('Usage: node scripts/verify-package-contract.mjs [--package-dir TRUSTED_EXTRACTED_DIR]');
const scratch = mkdtempSync(join(tmpdir(), 'penro-verify-pack-'));
const run = (exe, argv, cwd) => execFileSync(exe, argv, {
  cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024,
  env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', npm_config_offline: 'true' },
});

try {
  let root;
  if (args.length) root = realpathSync(resolve(args[1]));
  else {
    const flags = ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', scratch];
    // Use the invoking npm's JS entry on every platform when launched via npm run.
    let out;
    if (process.env.npm_execpath) out = run(process.execPath, [process.env.npm_execpath, ...flags], checkout);
    else if (process.platform === 'win32') {
      // Windows npm.cmd is not an executable: resolve npm-cli.js next to the Node installation.
      out = run(process.execPath, [join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), ...flags], checkout);
    } else out = run('npm', flags, checkout);
    const rows = JSON.parse(out);
    assert.equal(rows.length, 1, 'expected one locally packed artifact');
    const file = rows[0].filename;
    assert.ok(typeof file === 'string' && basename(file) === file && file.endsWith('.tgz'), 'unexpected npm pack output');
    // Only extract the freshly built local archive, not an arbitrary supplied tarball.
    run('tar', ['-xzf', join(scratch, file), '-C', scratch], scratch);
    root = realpathSync(join(scratch, 'package'));
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'penro-loop');
  assert.equal(manifest.private, true, 'do not accidentally publish this as upstream');
  assert.ok(Array.isArray(manifest.bundleDependencies) && manifest.bundleDependencies.includes('js-tiktoken'));
  assert.deepEqual(manifest.engines.dsh.split('||').map(x => x.trim()).sort(),
    ['0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.1-alpha.2'],
    'update compatibility expectations only after qualifying new hosts');

  function contained(entry) {
    const file = realpathSync(resolve(root, entry));
    const rel = relative(root, file);
    assert.ok(rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep), 'artifact escapes package: ' + entry);
    return file;
  }
  for (const entry of [...Object.values(manifest.exports), ...manifest.pi.extensions, manifest.dsh.bundle.patch,
    'NOTICE', 'LICENSE', 'scripts/export-v1-session.mjs', 'docs/upgrade-zh.md']) {
    assert.ok(statSync(contained(entry)).isFile(), 'missing regular file: ' + entry);
  }
  for (const entry of manifest.pi.skills) assert.ok(statSync(contained(entry)).isDirectory());
  // Evaluate self-reference imports in the released package (not fixtures or checkout sources).
  const smoke = String.raw`
    import assert from 'node:assert/strict';
    import { mkdirSync, realpathSync } from 'node:fs';
    import { createRequire } from 'node:module';
    import { isAbsolute, join, relative, sep } from 'node:path';
    const root = realpathSync(process.cwd());
    const require = createRequire(join(root, 'package.json'));
    const bundled = (p) => {
      const rel = relative(root, realpathSync(p));
      assert.ok(!isAbsolute(rel) && rel.startsWith('node_modules' + sep), 'runtime dependency resolved outside package: ' + p);
    };
    const lite = require.resolve('js-tiktoken/lite');
    bundled(lite); bundled(require.resolve('js-tiktoken/ranks/o200k_base')); bundled(createRequire(lite).resolve('base64-js'));
    const { apply, estimateTextTokens } = await import('penro-loop');
    const { createDshPlugin } = await import('penro-loop/dsh');
    const { default: pi } = await import('penro-loop/pi');
    const { PenroLoop } = await import('penro-loop/spi');
    for (const x of [apply, createDshPlugin, pi, PenroLoop]) assert.equal(typeof x, 'function');
    const count = estimateTextTokens('离线包 Unicode folding smoke test.');
    assert.ok(Number.isSafeInteger(count) && count > 0);
    const workspace = join(process.argv[1], 'fixture-workspace');
    mkdirSync(workspace, { mode: 0o700 });
    const options = {session: 'pack-test', directory: join(workspace, 'archive'), workspace, workspaceLink: false};
    const loop = new PenroLoop(options);
    const history = [
      {id:'1', role:'user', content:'Count rows.'},
      {id:'2', role:'assistant', content:'Checked every sample and the header. There were exactly 42 rows.'},
      {id:'3', role:'user', content:'Do not lose this latest request.'}];
    loop.sync(history);
    const [found] = loop.find(['every sample']);
    assert.ok(found);
    const edit = loop.replace([{start_id:found.id, text:'42 rows.'}]);
    const reopened = new PenroLoop(options);
    const nodes = reopened.sync(history);
    assert.deepEqual(nodes.at(-1).messages, [history[2]]);
    const changed = nodes.find(n => n.id === edit.changes[0].replacement);
    assert.ok(changed);
    assert.deepEqual(reopened.recover(changed.id), [history[1]]);
    console.log(JSON.stringify({tokenizerCount:count, imports:['desktop','dsh','pi','spi'], reopenedAndRecovered:true}));
  `;
  const checked = JSON.parse(run(process.execPath, ['--input-type=module', '-e', smoke, scratch], root));
  console.log(JSON.stringify({package: manifest.name, version: manifest.version, checked: 'unpacked, offline', ...checked}));
} finally {
  // Only the new directory allocated by this script, never --package-dir or a user session.
  rmSync(scratch, {recursive:true, force:true});
}
