/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
/** Offline end-to-end fold, public SPI, no model or network.
 * node scripts/bench-fold-spi.mjs CHECKOUT [groups=1024] [width=8] [trials=7]
 * Same warmed encoder, fresh archive per trial; compare alternating checkouts,
 * not one process's first build vs another's warmed steady state.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
const [where = '.', count = '1024', width = '8', runs = '7'] = process.argv.slice(2);
const [n, w, rounds] = [count,width,runs].map(Number);
if (![n,w,rounds].every(Number.isSafeInteger) || n <= w || w < 1 || rounds < 1) throw Error('Invalid fixture size');
const { PenroLoop } = await import(pathToFileURL(resolve(where,'src/spi.ts')));
const { estimateTextTokens } = await import(pathToFileURL(resolve(where,'src/measure.ts')));
estimateTextTokens('warm-up');
const fixture = Array.from({length:n},(_,i)=>({id:'M'+i,role:i%3===0?'user':'assistant',
  content: ('report '+i+' beta running systems with 3.14 items; 复杂🌲.\n').repeat(8) + 'UniqueKey'+i}));
fixture[n-1].role='user';
const times=[], cpuTimes=[], digests=new Set();
for(let trial=0;trial<=rounds;trial++){
  const workspace=mkdtempSync(join(tmpdir(),'penro-foldbench-'));
  try {
    const opts={session:'bench', workspace, directory:join(workspace,'archive'),workspaceLink:true};
    const api=new PenroLoop(opts);
    const v=api.sync(fixture), i=Math.floor((n-w-1)/2);
    const cpuStart=process.cpuUsage(), start=performance.now();
    const result=api.replace([{start_id:v[i].id,end_id:v[i+w-1].id,text:'bench summary'}]);
    const elapsed=performance.now()-start, cpu=process.cpuUsage(cpuStart);
    const expected=fixture.slice(i,i+w), summary=result.messages.find(x=>x.text);
    assert.ok(summary?.text?.includes('history.txt:')||summary?.text?.includes('/catalog/'));
    assert.deepEqual(api.sources(summary.id),expected);
    assert.deepEqual(new PenroLoop(opts).recover(summary.id),expected);
    assert.equal(result.messages.length,n-w+1);
    assert.equal(result.messages.at(-1).messages[0].content,fixture.at(-1).content);
    digests.add(createHash('sha256').update(JSON.stringify(result)).digest('hex'));
    if(trial) { times.push(elapsed); cpuTimes.push((cpu.user+cpu.system)/1000); }
  } finally { rmSync(workspace,{recursive:true,force:true}); }
}
assert.equal(digests.size,1);
const sorted=[...times].sort((a,b)=>a-b);
console.log(JSON.stringify({node:process.version,groups:n,width:w,trials:rounds,p50ms:+sorted[Math.floor((rounds-1)/2)].toFixed(3),cpuSamplesMs:cpuTimes.map(x=>+x.toFixed(3)),samplesMs:times.map(x=>+x.toFixed(3)),digest:[...digests][0]}));
