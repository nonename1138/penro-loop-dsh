// Windows/Linux, Node >=22.18; plugin sources + production npm dependencies.
// Synthetic DSH surface only. No host installation, model, network, profile, or personal archive.
import { mkdtempSync, mkdirSync, rmSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { createDshPlugin, publicMessage } from '../integrations/dsh.ts';
import { dashboard, buildDashboardSnapshot, browse } from '../integrations/dsh-dashboard.ts';

const counts=(process.argv[2]??'64,512,2048').split(',').map(Number);
const rounds=Number(process.argv[3]??21), words=Number(process.argv[4]??12);
if(!Number.isSafeInteger(words)||words<1||words>5000)throw Error('words per surface message must be 1..5000');
if (!counts.length || counts.some(n=>!Number.isSafeInteger(n)||n<8||n>20000) || !Number.isSafeInteger(rounds)||rounds<5||rounds>1000) throw Error('Usage: node scripts/bench-dsh-surface.mjs [64,512,2048] [21]');
const tmp=realpathSync(tmpdir()), root=mkdtempSync(join(tmp,'penro-synthetic-surface-'));
process.env.HOME=process.env.USERPROFILE=process.env.DSH_HOME=root;
async function measure(fn) {
  for(let i=0;i<3;i++) await fn();
  const samples=[];
  for(let i=0;i<rounds;i++) { const begin=performance.now();await fn();samples.push(performance.now()-begin); }
  samples.sort((a,b)=>a-b);
  const percentile=q=>+samples[Math.ceil(q*rounds)-1].toFixed(3);
  return {p50:percentile(.5),p95:percentile(.95)};
}
try {
  for(const n of counts) {
    const id='synthetic-'+n, listeners=new Map(); let tool;
    const ctx={on:(k,fn)=>listeners.set(k,fn),systemPrompt:{section(){}},tools:{register:t=>{tool=t}},commands:{register(){}}};
    const surface=Array.from({length:n},(_,i)=>({id:'m'+i, role:i%2?'assistant':'user', source:{kind:i%2?'model':'user'},
      content:[{type:'text',text:'Synthetic example '+i+' '+('word '.repeat(words))+(i===n-1?' endmarker':'')}] }));
    const events=surface.map((msg,i)=>({seq:i,type:msg.role+'/message',data:msg.role==='user'?msg:{message:msg}}));
    const session={id,header:{id,cwd:root},surface:{nodes:events.map(e=>e.seq)},deriveMessages:()=>surface.slice(),snapshotEvents:()=>events.slice(),requestContext:()=>({model:'offline',contextWindow:1_000_000})};
    const agent={session};let core;
    createDshPlugin({dshHome:root,storageRoot:join(root,'archives'),usableWindow:1_000_000,onCore:c=>{core=c;}}).apply(ctx);
    await listeners.get('agent/created')({agent});
    const decision={kind:'enter',messages:[]};
    const pre=()=>listeners.get('agent/pre-step')({agent},async()=>decision);
    await pre();
    const rows=surface.map(m=>publicMessage(m,core));
    const state={core,panel:true,frozen:false,usableWindow:1_000_000,usage:{uncachedInput:0,cachedInput:0,cacheWrite:0,output:0,avoided:0},records:{compactions:[],recoveries:[],offloads:[]}};
    const recs=core.view(); assert.equal(recs.length,n);
    const outputDir=join(core.archive,'tool-out'); mkdirSync(outputDir,{recursive:true}); writeFileSync(join(outputDir,'t01.txt'),'example record '.repeat(25000));
    assert.equal(browse(core,{kind:'groups',query:'endmarker'}).items.length,1);
    assert.equal(browse(core,{kind:'group',id:recs[n-1].id}).group.id,recs[n-1].id);
    assert.equal(browse(core,{kind:'offload',id:'t01.txt',offset:180000}).offload.content.length,12000);
    const find=()=>tool.execute({action:'find',queries:['endmarker']},{agent,callId:'synthetic-call'});
    assert.equal((await find()).status,'context_lookup');
    const ops={preStep:pre,findTool:find,publicTranslate:()=>surface.map(m=>publicMessage(m,core)),coreSync:()=>core.sync(rows),coreView:()=>core.view(),notice:()=>core.buildTransientNotice(false),dashboardSnapshot:()=>buildDashboardSnapshot(id,dashboard(state),1),
      firstGroupPage:()=>browse(core,{kind:'groups',limit:20}),searchLastGroup:()=>browse(core,{kind:'groups',query:'endmarker'}),archiveGroup:()=>browse(core,{kind:'group',id:recs[n-1].id}),offloadOffset180k:()=>browse(core,{kind:'offload',id:'t01.txt',offset:180000})};
    const timings={};for(const [name,fn] of Object.entries(ops)) timings[name]=await measure(fn);
    console.log(JSON.stringify({platform:process.platform,node:process.version,n,rounds,words,unit:'ms',timings}));
  }
} finally { if(dirname(realpathSync(root))!==tmp) throw Error('Unexpected temp root'); rmSync(root,{recursive:true,force:true}); }
