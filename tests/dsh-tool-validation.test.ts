/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedDshToolArgs, dshToolActions } from '../integrations/dsh-tool-validation.ts';
import { createDshPlugin } from '../integrations/dsh.ts';

test('personal DSH action grammar preserves its extended actions and detaches requests before awaits', () => {
  const valid = [
    {action:'find',queries:[' literal ','literal 2']},
    {action:'replace',changes:[{start_id:'r000001',end_id:'x000002',text:null}]},
    {action:'recover',id:'x000001',offset:0}, {action:'status'}, {action:'read',id:'t01.jsonl'},
    {action:'panel',panel:false}, {action:'preset',preset:'paper-v1'}, {action:'freeze'}, {action:'unfreeze'},
  ];
  assert.deepEqual(valid.map(r=>r.action).sort(), [...dshToolActions].sort());
  for(const request of valid) assert.deepEqual(checkedDshToolArgs(request),request);
  const q = valid[0], snapshot = checkedDshToolArgs(q);
  q.queries![0] = 'changed'; assert.deepEqual(snapshot.queries,[' literal ','literal 2']);
  const edit = valid[1], authorized = checkedDshToolArgs(edit);
  edit.changes![0].start_id = 'r000999';
  assert.deepEqual(authorized.changes,[{start_id:'r000001',end_id:'x000002',text:null}]);
  assert.deepEqual(checkedDshToolArgs({action:'find',queries:['q'],changes:[],id:null,offset:null}), {action:'find',queries:['q']});
  assert.deepEqual(checkedDshToolArgs({action:'replace',queries:null,changes:[{start_id:'r000001',end_id:null,text:null,correction:null,override:false}]}), {action:'replace',changes:[{start_id:'r000001',text:null}]});
  assert.deepEqual(checkedDshToolArgs({action:'read',id:'t01.txt',offset:null}), {action:'read',id:'t01.txt'});
});

test('DSH accepts strict-provider null placeholders on every action without losing deletion or false panel state', () => {
  const placeholders = { queries: null, changes: null, id: null, offset: null, preset: null, panel: null };
  const requests = [
    { action: 'find', queries: ['literal'] },
    { action: 'replace', changes: [{ start_id: 'x000002', text: null }] },
    { action: 'read', id: 't01.txt' }, { action: 'recover', id: 'r000003' },
    { action: 'preset', preset: 'experimental' }, { action: 'panel', panel: false },
    { action: 'status' }, { action: 'freeze' }, { action: 'unfreeze' },
  ];
  assert.deepEqual(requests.map(r => r.action).sort(), [...dshToolActions].sort());
  for (const request of requests) {
    const full = { ...placeholders, ...request };
    if (request.changes) full.changes = request.changes.map(change => ({
      ...change, end_id: null, correction: null, override: null,
    }));
    assert.deepEqual(checkedDshToolArgs(full), request);
  }
});

test('empty direction arrays and inactive flags normalize away while active flags survive', () => {
  const find = { action: 'find', queries: ['q'] };
  assert.deepEqual(checkedDshToolArgs({ ...find, changes: [] }), find);
  const change = { start_id: 'x000001', text: 'correction' };
  for (const flags of [{}, { correction: true }, { override: true }]) {
    const changes = [{ ...change, correction: false, override: false, ...flags }];
    assert.deepEqual(checkedDshToolArgs({ action: 'replace', queries: [], changes }),
      { action: 'replace', changes: [{ ...change, ...flags }] });
  }
});

test('malformed DSH tool envelopes fail before consulting the host session or hydrating state', async () => {
  let registered!: {execute:(args:unknown,exec:unknown)=>Promise<unknown>};
  const ctx = {on(){},systemPrompt:{section(){}},tools:{register(t:typeof registered){registered=t;}},commands:{register(){}}};
  createDshPlugin().apply(ctx);
  let accesses = 0; const exec = {get agent(){accesses++; throw Error('unexpected host access');}};
  for(const input of [
    null, [], {}, {action:'other'}, {action:'status',id:'r000001'}, {action:'freeze',queries:['help']},
    {action:'unfreeze',preset:'latest'}, {action:'panel',panel:'false'}, {action:'preset',preset:'unexpected'},
    {action:'find',queries:[]}, {action:'find',queries:['']}, {action:'find',queries:Array(9).fill('a')},
    {action:'find',queries:['q'],changes:[{start_id:'r000001',text:'x'}]}, {action:'replace',queries:['q'],changes:[{start_id:'r000001',text:'x'}]},
    {action:'status',extra:null}, {action:'status',panel:false}, {action:'panel',panel:null},
    {action:'replace',changes:[{start_id:'r000001',text:null,extra:null}]},
    {action:'replace',changes:[{start_id:'r1',text:null}]},
    {action:'replace',changes:[{start_id:'r000001',end_id:'@end',text:null}]},
    {action:'replace',changes:[{start_id:'r000001',text:'   '}]},
    {action:'replace',changes:[{start_id:'r000001',text:'summary',correction:0}]},
    {action:'replace',changes:[{start_id:'r000001',text:'summary',override:'true'}]},
    {action:'find',queries:null}, {action:'replace',changes:null}, {action:'status',unknown:null},
    {action:'replace',changes:[]}, {action:'replace',changes:[null]},
    {action:'replace',changes:[{start_id:'r000001'}]}, {action:'replace',changes:[{start_id:'r000001',text:'ok',extra:0}]},
    {action:'replace',changes:[{start_id:'r000001',text:null}],id:'r000001'},
    {action:'recover',id:'missing'}, {action:'read',id:'not-an-offload'}, {action:'read',id:'t01.txt',offset:-1},
  ]) await assert.rejects(registered.execute(input,exec),/Invalid/);
  assert.equal(accesses,0);
});
