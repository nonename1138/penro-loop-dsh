/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Tiktoken } from 'js-tiktoken/lite';
import ranks from 'js-tiktoken/ranks/o200k_base';
import { Runtime } from '../src/runtime.ts';
import { PenroLoop, type Message } from '../src/spi.ts';
import { session } from './session.ts';

test('default fold directory is identical to exact whole-string estimation, including boundary lines', t => {
  const encoder = new Tiktoken(ranks), memo = new Map<string,number>();
  const exact = (s:string) => {
    let n = memo.get(s); if (n === undefined) { n = encoder.encode(s, [], []).length; memo.set(s,n); }
    return n;
  };
  const ascii=(n:number)=>'row 713: x / y. '.repeat(Math.ceil(n/16)).padEnd(n,'!').slice(0,n);
  const rows=['中🌱e\u0301  ', ascii(998), ascii(999), ascii(2047),
    '猫 42, '.repeat(90), '\tline with\r\n\\end', ascii(3010), '', '@@continued 2'];
  const raw:Message[] = rows.map((content,i)=>({id:'m'+i,role:i%2?'user':'assistant',content}));
  raw.push({id:'keep',role:'user',content:'latest question'});
  function fold(tokenEstimator?: (s:string)=>number) {
    const opts = {...session(t),workspaceLink:true,tokenEstimator}, loop = new PenroLoop(opts);
    const view=loop.sync(raw), end=view.length-2;
    const result=loop.replace([{start_id:view[0].id,end_id:view[end].id,text:'summary'}]);
    assert.deepEqual(result.messages.at(-1)!.messages,[raw.at(-1)]);
    assert.deepEqual(new PenroLoop(opts).recover(result.messages[0].id),raw.slice(0,-1));
    return result;
  }
  assert.deepEqual(fold(),fold(exact));
});

test('prepare is not adoption; editing exposed prepared/adopted data cannot alter facts or journal', t => {
  const opts=session(t), rt = new Runtime(opts.session,opts.directory,opts.workspace);
  const raw:Message[] = [{id:'a',role:'assistant',content:[{type:'text',text:'alpha'}]},
    {id:'b',role:'assistant',content:'bravo'},{id:'c',role:'user',content:'keep'}];
  const [a,b,c]=rt.sync(raw);
  const pending=rt.prepare([{start_id:a.id,end_id:b.id,replacement_markdown:'notes'}]);
  assert.deepEqual(rt.view().map(n=>n.id),[a.id,b.id,c.id]);
  const chosen=pending.changes[0].replacement!;
  pending.changes[0].sources.length=0;
  pending.messages[0].text='outside'; pending.messages.at(-1)!.messages![0].content='outside';
  rt.adopt(pending.commit);
  assert.deepEqual(rt.sources(chosen),raw.slice(0,2));
  assert.equal(rt.view()[0].text,'notes');
  const done=rt.replace([{start_id:chosen,end_id:chosen,replacement_markdown:'revised'}]);
  const rev=done.changes[0].replacement!;
  done.changes[0].sources.pop(); done.messages[0].sources.length=0;
  done.messages.at(-1)!.messages![0].content='outside';
  for (const current of [rt,new Runtime(opts.session,opts.directory,opts.workspace)]) {
    assert.deepEqual(current.sources(rev),raw.slice(0,2));
    assert.deepEqual(current.view().at(-1)!.messages,[raw.at(-1)]);
  }
});

test('specialized runtime still dispatches through its preparation override', t => {
  class ObservedRuntime extends Runtime {
    calls = 0;
    override prepare(...args: Parameters<Runtime['prepare']>) {
      this.calls++;
      return super.prepare(...args);
    }
  }
  const opts=session(t), rt=new ObservedRuntime(opts.session,opts.directory,opts.workspace);
  const [a]=rt.sync([{id:'a',role:'assistant',content:'selected'}]);
  rt.replace([{start_id:a.id,end_id:a.id,replacement_markdown:'archived'}]);
  assert.equal(rt.calls,1);
});
