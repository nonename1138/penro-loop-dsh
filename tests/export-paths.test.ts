import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';
import { session } from './session.ts';

test('archive containment is component- and volume-aware in each path dialect', async () => {
  const cli = new URL('../scripts/export-v1-session.mjs', import.meta.url);
  const {pathWithin}: {pathWithin(root: string, candidate: string, dialect: typeof win32): boolean} = await import(cli.href);
  for (const [path,root] of [[win32,'D:/work/data'],[posix,'/work/data']] as const) {
    assert.equal(pathWithin(root,root,path),true);
    assert.equal(pathWithin(root,path.join(root,'child'),path),true);
    assert.equal(pathWithin(root,path.dirname(root),path),false);
    assert.equal(pathWithin(root,root+'-copy',path),false);
  }
  assert.equal(pathWithin('C:/work/data','D:/work/data',win32),false);
});

// Exercise the user-facing offline CLI with a real, digest-valid nested message value.
test('offline export refuses source-dependent paths before creating a destination', t => {
  const {workspace} = session(t), source = join(workspace, 'archive with spaces'), target = join(workspace, 'export');
  mkdirSync(source);
  const file = join(source, 'history.jsonl');
  const run = (dry: boolean) => spawnSync(process.execPath,
    ['scripts/export-v1-session.mjs', ...(dry ? ['--dry-run'] : []), source, target], {encoding: 'utf8'});
  const fixture = (arg: string) => {
    const node = {id:'r1', complete:true, sources:[],
      messages:[{id:'m', role:'assistant', content:[{type:'tool_call', name:'view', arguments:{path:arg}}]}]};
    const key = createHash('sha256').update(JSON.stringify(node)).digest('hex');
    return JSON.stringify({kind:'fact',key,node}) + '\n';
  };
  for (const arg of [join(source,'note.txt'), source.replaceAll('\\','/') + '/note.txt',
    JSON.stringify({arg:join(source,'note.txt')}), String.raw`local\catalog\summary.md`, 'local/catalog/summary.md']) {
    const record = fixture(arg);
    writeFileSync(file, record);
    for (const dry of [true,false]) {
      const proc = run(dry);
      assert.notEqual(proc.status, 0);
      assert.match(proc.stderr, /Cannot preserve evidence or path-dependent content/);
      assert.equal(existsSync(target), false);
    }
    assert.equal(readFileSync(file, 'utf8'), record);
  }
  // Being mere prose mentioning a catalog is not itself a path dependency.
  const plain = fixture('A printed catalog is useful.');
  writeFileSync(file, plain);
  assert.equal(run(true).status, 0);
  assert.equal(existsSync(target), false);
  assert.equal(run(false).status, 0);
  assert.equal(readFileSync(join(target,'history.jsonl'),'utf8'), plain);
});

test('offline export refuses extended records even without fork origin or evidence fields', async t => {
  const {workspace} = session(t), source=join(workspace,'source'), target=join(workspace,'v1');
  mkdirSync(source);
  const node={id:'r000001',sources:[],complete:true,messages:[{id:'m',role:'assistant',content:'abcdef'}]},
    key=createHash('sha256').update(JSON.stringify(node)).digest('hex'),
    fact={kind:'fact',key,node}, layoutFact={...fact,layout:[[1,3,3]]},
    tail=[{kind:'original',id:node.id,key},{kind:'live',value:{session:'s',nextId:2,base:[node.id]}}],
    batch=(first: typeof fact) => ({penroJournalBatch:1,events:[first,...tail]});
  const {exportV1Session}=await import(new URL('../scripts/export-v1-session.mjs',import.meta.url).href);
  for(const physical of [[layoutFact,...tail],[batch(layoutFact)],[{...batch(fact),futureFormat:1}]]) {
    const bytes=physical.map(row=>JSON.stringify(row)).join('\n')+'\n', file=join(source,'history.jsonl');
    writeFileSync(file,bytes);
    for(const dryRun of [true,false]) {
      await assert.rejects(exportV1Session(source,target,dryRun),/unsupported journal record fields/i);
      assert.equal(existsSync(target),false);
      assert.equal(readFileSync(file,'utf8'),bytes);
    }
  }
});
