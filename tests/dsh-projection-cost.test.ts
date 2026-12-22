import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Runtime, syncWithoutView } from '../src/runtime.ts';
import { PenroLoop, type Message } from '../src/spi.ts';
import { session } from './session.ts';

test('adapter sync shares durable projection semantics, not caller-owned objects or cached message identities', t => {
  const o = session(t), p = session(t);
  const a = new PenroLoop({...o, workspaceLink:false}), b = new PenroLoop({...p, workspaceLink:false});
  const m = (id: string, text: string): Message => ({id, role:'user', content:[{type:'text',text}]});
  const inputs: Message[][] = [
    [m('A','old'),m('B','two')], [m('A','old'),m('B','two')],
    [m('A','changed under same ID'),m('B','two')], [m('B','two'),m('A','changed under same ID')],
    [m('B','two')], [m('B','two'),m('C','last')],
  ];
  for (const rows of inputs) {
    const expected = a.sync(rows);
    assert.equal(b[syncWithoutView](rows), undefined);
    assert.deepEqual(b.view(),expected);
    assert.deepEqual(b.find(['two','changed']),a.find(['two','changed']));
    assert.equal(readFileSync(join(o.directory,'history.txt'),'utf8'),readFileSync(join(p.directory,'history.txt'),'utf8'));
    expected[0].messages![0].content='mutation of a public result';
    assert.deepEqual(a.view(),b.view());
  }
  assert.throws(()=>b[syncWithoutView]([m('a','1'),m('a','2')]), /unique stable/);
  assert.deepEqual(a.view(),new PenroLoop({...p,workspaceLink:false}).view());
});

test('sync without returned nodes still rejects missing evidence that would fail public sync after relocation', t => {
  const o = session(t);
  const old = new Runtime(o.session,o.directory,o.workspace);
  const input = [{id:'a',role:'assistant',content:'source'}, {id:'b',role:'user',content:'next'}];
  const [a] = old.sync(input);
  old.replace([{start_id:a.id,end_id:a.id,replacement_markdown:'summary',evidence:{
    version:1,prefix:'synthetic-old-location',bodyEnd:7,spans:[{cue:'test',count:1,slices:[['missing-revision',0,1]]}]
  }}]);
  const core = new PenroLoop({...o,workspaceLink:false});
  assert.throws(()=>core.sync(input), /Unresolvable archive evidence/);
  assert.throws(()=>core[syncWithoutView](input), /Unresolvable archive evidence/);
});
