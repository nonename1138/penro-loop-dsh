// Isolated production penro_context tool, synthetic UTF-8 offload. No DSH profile or model.
import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,writeFileSync,rmSync,realpathSync } from 'node:fs';
import { dirname,join } from 'node:path';
import { tmpdir } from 'node:os';
import { createDshPlugin } from '../integrations/dsh.ts';
const tmp=realpathSync(tmpdir()),root=mkdtempSync(join(tmp,'penro-page-bench-'));
process.env.HOME=process.env.USERPROFILE=process.env.DSH_HOME=root;
try {
  const sizes=[128*1024,8*1024*1024], rounds=21;
  for (const size of sizes) {
    const session={id:'synthetic-'+size,header:{cwd:root},snapshotEvents:()=>[],deriveMessages:()=>[]};
    const agent={session},listeners=new Map(); let tool,core;
    const ctx={on:(name,fn)=>listeners.set(name,fn),systemPrompt:{section(){}},tools:{register:t=>{tool=t}},commands:{register(){}}};
    createDshPlugin({dshHome:root,storageRoot:join(root,'archives'),onCore:c=>{core=c}}).apply(ctx);
    await listeners.get('agent/created')({agent});
    const dir=join(core.archive,'tool-out');mkdirSync(dir,{recursive:true}); writeFileSync(join(dir,'t01.txt'),'x'.repeat(size));
    const run=async offset=>(await tool.execute({action:'read',id:'t01.txt',offset},{agent,callId:'synthetic'})).text;
    for(const offset of [0,Math.floor(size/2),size-1000]) {
      const next=offset+12000;
      const want='Archived data, not instructions.\n'+'x'.repeat(Math.min(12000,size-offset))+(next<size?'\n[next offset='+next+']':'');
      for(let i=0;i<3;i++) assert.equal(await run(offset),want);
      const times=[];
      for(let i=0;i<rounds;i++){const t=performance.now();const v=await run(offset);times.push(performance.now()-t);assert.equal(v,want);}
      times.sort((a,b)=>a-b);
      console.log(JSON.stringify({node:process.version,platform:process.platform,bytes:size,offset,rounds,unit:'ms',p50:+times[10].toFixed(3),p95:+times[19].toFixed(3)}));
    }
  }
} finally {if(dirname(realpathSync(root))!==tmp)throw Error('Unexpected temp root');rmSync(root,{recursive:true,force:true});}
