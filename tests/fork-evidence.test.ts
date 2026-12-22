import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, unlinkSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PenroLoop } from '../src/spi.ts';
import { Storage } from '../src/storage.ts';
import { Runtime } from '../src/runtime.ts';
import { session } from './session.ts';

const source = (id: string, content: string, role = 'assistant') => ({id, content, role});
const rows = (dir: string) => readFileSync(join(dir, 'history.txt'),'utf8').split('\n');
function cited(text: string, dir: string) {
  const page = /\/catalog\/([\w.-]+\.md)/.exec(text);
  if (page) text = readFileSync(join(dir,'catalog',page[1]),'utf8');
  const lines = rows(dir);
  return [...text.matchAll(/history\.txt:(\d+)-(\d+)/g)].flatMap(([,a,b]) => lines.slice(+a-1,+b));
}
test('through a disjoint fold retains cited revisions without admitting other messages, edits or receipts', t => {
  const P = session(t), C = session(t), G = session(t);
  const p = new PenroLoop(P);
  const [a,b,c,q] = p.sync([source('a','alpha datum'),source('b','unselected middle'),source('c','charlie datum'),source('q','unselected future','user')]);
  const result = p.replace([{start_id:a.id,text:'selected'},{start_id:c.id,text:null}]);
  const s = result.messages[0];
  assert.deepEqual(p.recover(s.id).map(x=>x.id),['a']); // direct sources are not the evidence directory
  const expected = cited(s.text!,P.directory);
  assert.ok(expected.includes('alpha datum') && expected.includes('charlie datum'));
  const child = p.fork({...C, point:{through:s.id}});
  const [local] = child.view();
  assert.deepEqual(child.view().map(n=>n.id),[s.id]);
  assert.deepEqual(cited(local.text!, C.directory),expected);
  assert.deepEqual(child.recover(s.id).map(x=>x.id),['a']);
  assert.ok(!child.history().includes(result.commit));
  assert.ok(!child.historicalNode(c.id)); // evidence-only is not a version/lookup capability
  for (const n of [b,q]) assert.equal(child.historicalNode(n.id),undefined);
  assert.doesNotMatch(rows(C.directory).join('\n'),/unselected middle|unselected future/);
  const reopened = new PenroLoop(C);
  const grand = reopened.fork({...G, point:{commit:reopened.history().at(-1), through:s.id}});
  assert.deepEqual(cited(grand.view()[0].text!,G.directory),expected);
  const fold = reopened.replace([{start_id:s.id,text:'second fold'}]).messages[0];
  assert.deepEqual(cited(fold.text!,C.directory),expected);
  assert.deepEqual(cited(p.view()[0].text!, P.directory),expected);
});

test('a full commit fork uses the custom-estimator layout on first view and restart', t => {
  const P=session(t), C=session(t), estimator=(s:string)=>4*s.length;
  const p=new PenroLoop({...P,tokenEstimator:estimator});
  const [raw]=p.sync([source('a','x'.repeat(1000)),source('q','question','user')]);
  const result=p.replace([{start_id:raw.id,text:'fold'}]);
  const parent=cited(result.messages[0].text!,P.directory);
  assert.ok(parent.includes('@@continued 2')); // not passing by switching the parent to default layout
  const child=p.fork({...C,point:{commit:result.commit}});
  assert.deepEqual(cited(child.view()[0].text!,C.directory),parent);
  assert.deepEqual(cited(new PenroLoop({...C,tokenEstimator:estimator}).view()[0].text!,C.directory),parent);
});

test('pinned citations survive another estimator, deleted child projection and an independent grandchild', t => {
  const P=session(t),C=session(t),G=session(t);
  const p=new PenroLoop({...P,tokenEstimator:s=>4*s.length});
  const [a]=p.sync([source('a','x'.repeat(1000)+'suffix'),source('q','next','user')]);
  const one=p.replace([{start_id:a.id,text:'one'}]);
  const expected=cited(one.messages[0].text!,P.directory);
  const two=p.replace([{start_id:one.messages[0].id,text:'two'}]);
  // Reopen the parent under a different estimator. Its *recorded* old rows still bind citations.
  const changed=new PenroLoop(P);
  const child=changed.fork({...C,point:{commit:two.commit}});
  assert.deepEqual(cited(child.view()[0].text!,C.directory),expected);
  unlinkSync(join(C.directory,'history.txt'));
  const rebuilt=new PenroLoop({...C,tokenEstimator:s=>s.length});
  assert.deepEqual(cited(rebuilt.view()[0].text!,C.directory),expected);
  const ancestor=rebuilt.at({commit:one.commit})[0];
  assert.deepEqual(cited(ancestor.text!,C.directory),expected);
  const grand=rebuilt.fork({...G,point:{commit:one.commit}});
  assert.deepEqual(cited(grand.view()[0].text!,G.directory),expected);
});

test('an unavailable or inconsistent source layout rejects before journal publication; clean retry succeeds', t=>{
  const P=session(t),C=session(t),p=new PenroLoop(P);
  const [a]=p.sync([source('a','alpha original'),source('z','future only','user')]);
  const {commit}=p.replace([{start_id:a.id,text:'summary'}]);
  const journal=join(P.directory,'history.jsonl'),file=join(P.directory,'history.txt');
  const before=readFileSync(journal),view=readFileSync(file,'utf8');
  for (const substitute of [undefined,view.replace('alpha original','incorrect body')]) {
    if(substitute===undefined) unlinkSync(file); else writeFileSync(file,substitute);
    assert.throws(()=>p.fork({...C,point:{commit}}),/ENOENT|fork evidence/);
    assert.ok(!existsSync(join(C.directory,'active.json')));
    const target=join(C.directory,'history.jsonl');
    assert.ok(!existsSync(target)||readFileSync(target).length===0);
    assert.deepEqual(readFileSync(journal),before);
    if(substitute!==undefined) assert.equal(readFileSync(file,'utf8'),substitute);
  }
  writeFileSync(file,view);
  assert.ok(p.fork({...C,point:{commit}}).view()[0].text?.includes('summary'));
});

test('receipt outside a selected prefix does not become replayable through its transferred evidence', t=>{
  const P=session(t),C=session(t),p=new PenroLoop(P);
  const [a,,c]=p.sync([source('a','alpha'),source('b','omit middle'),source('c','charlie'),
    source('q','future request','user'),{...source('op','fold'),calls:['fold-op']}]);
  const result=p.replace([{start_id:a.id,text:'one'},{start_id:c.id,text:null}],'fold-op');
  assert.ok(p.completedHostCall('fold-op'));
  const child=p.fork({...C,point:{through:result.messages[0].id}});
  assert.deepEqual(child.receipts,{});
  assert.equal(child.completedHostCall('fold-op'),undefined);
  assert.ok(cited(child.view()[0].text!,C.directory).includes('charlie'));
  assert.doesNotMatch(rows(C.directory).join('\n'),/future request|omit middle|fold-op/);
});

test('a selected revision and an older evidence-only revision may share a logical node ID', t=>{
  const P=session(t),C=session(t),H=session(t),p=new PenroLoop(P);
  const [a]=p.sync([source('a','older revision'),source('q','question','user')]);
  const original=p.replace([{start_id:a.id,text:'summary'}]);
  // Construct a multi-revision archive with the public storage fixture API, not
  // two different host sessions. The subsequent forks go through the public SPI.
  const store=new Storage(P.directory),state=store.load(P.session);
  const latest={...state.nodes[a.id],messages:[source('a','later revision')]};
  state.nodes[a.id]=latest;
  store.append(state,[latest]);
  const parent=new PenroLoop(P);
  const child=parent.fork({...C,point:{}});
  assert.equal(child.historicalNode(a.id)?.messages?.[0].content,'later revision');
  assert.ok(cited(child.view()[0].text!,C.directory).includes('older revision'));
  assert.ok(!cited(child.view()[0].text!,C.directory).includes('later revision'));
  assert.ok(!child.history().includes(original.commit)); // availability of old evidence cannot import a version
  const past=parent.fork({...H,point:{commit:original.commit,through:original.messages[0].id}});
  assert.equal(past.historicalNode(a.id)?.messages?.[0].content,'older revision');
  assert.doesNotMatch(readFileSync(join(H.directory,'history.jsonl'),'utf8'),/later revision/);
});

test('missing immutable revision is not guessed from a live node ID or copied parent paths',t=>{
  const P=session(t), C=session(t), p=new PenroLoop(P);
  const [a]=p.sync([source('a','source'),source('q','question','user')]);
  const runtime=new Runtime(P.session,P.directory,P.workspace);
  const {commit}=runtime.replace([{start_id:a.id,end_id:a.id,replacement_markdown:'fixture',evidence:{
    version:1,prefix:P.directory,bodyEnd:7,spans:[{cue:'missing',count:1,slices:[['0'.repeat(64),0,1]]}]
  }}]);
  const original=readFileSync(join(P.directory,'history.jsonl'));
  const parent=new PenroLoop(P);
  assert.throws(()=>parent.fork({...C,point:{commit}}),/fork evidence|Unresolvable/);
  assert.ok(!existsSync(join(C.directory,'active.json')));
  assert.deepEqual(readFileSync(join(P.directory,'history.jsonl')),original);
});

test('the catalog quotes a slice; the smallest materialized evidence unit is its complete immutable fact',t=>{
  const P=session(t),C=session(t),p=new PenroLoop(P);
  const [a,between,c]=p.sync([source('a','direct'),source('b','unselected middle'),
    source('c','other line in same fact\nselected line\nlast line in same fact'),source('q','unrelated future','user')]);
  const h=rows(P.directory).find(r=>r.startsWith('@@ '+c.id+' revision='))!;
  const rev=/revision=([a-f0-9]+)/.exec(h)![1];
  const runtime=new Runtime(P.session,P.directory,P.workspace);
  const saved=runtime.replace([{start_id:a.id,end_id:a.id,replacement_markdown:'slice',evidence:{
    version:1,prefix:P.directory,bodyEnd:5,spans:[{cue:'one row',count:1,slices:[[rev,2,1]]}]
  }},{start_id:c.id,end_id:c.id,replacement_file:null}]);
  const parent=new PenroLoop(P),s=parent.at({commit:saved.commit})[0];
  const child=parent.fork({...C,point:{through:s.id}});
  assert.deepEqual(cited(child.view()[0].text!,C.directory),['selected line']);
  assert.equal(child.historicalNode(c.id),undefined);
  assert.equal(child.historicalNode(between.id),undefined);
  const physical=rows(C.directory).join('\n');
  assert.match(physical,/other line in same fact/);
  assert.match(physical,/last line in same fact/);
  assert.doesNotMatch(physical,/unselected middle|unrelated future/);
});

for(const fault of ['missing','reflowed'] as const) test('grandchild uses its source journal pins when the readable cache is '+fault,t=>{
  const P=session(t),C=session(t),G=session(t);
  const parent=new PenroLoop({...P,tokenEstimator:s=>4*s.length});
  const raw='a'.repeat(400)+'b'.repeat(600);
  const [a]=parent.sync([source('a',raw),source('q','question','user')]);
  const saved=parent.replace([{start_id:a.id,text:'fold'}]);
  const s=saved.messages[0], expected=cited(s.text!,P.directory);
  parent.fork({...C,point:{commit:saved.commit}});
  const path=join(C.directory,'history.txt');
  let alternate: string|undefined;
  if(fault==='missing') unlinkSync(path);
  else {
    const lines=rows(C.directory),at=lines.indexOf('@@continued 2');
    assert.ok(at>=0);
    assert.deepEqual([JSON.parse(lines[at+1]),JSON.parse(lines[at+2])],[raw.slice(0,500),raw.slice(500)]);
    // Still the same original bytes, valid JSON chunks, row count and revision;
    // only the split moves by one. Accepting that split would silently change a citation.
    lines[at+1]=JSON.stringify(raw.slice(0,499)); lines[at+2]=JSON.stringify(raw.slice(499));
    alternate=lines.join('\n');
    writeFileSync(path,alternate);
  }
  // Deliberately do not call the source's view()/sync() to repair its cache.
  const grand=new PenroLoop(C).fork({...G,point:{through:s.id}});
  assert.deepEqual(cited(grand.view()[0].text!,G.directory),expected);
  if(fault==='missing') assert.ok(!existsSync(path));
  else assert.equal(readFileSync(path,'utf8'),alternate);
});
