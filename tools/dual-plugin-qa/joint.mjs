// Real local host and both real plugins. Only the answering model is scripted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const {resolve,join}=path;
const root=resolve(process.cwd()), state=JSON.parse(fs.readFileSync(join(root,'fixture.json'),'utf8'));
const {factMarker,topic,receipt,summary,a,b,child,control}=state;
assert.ok(fs.existsSync(join(root,'JOINT-QA-ISOLATED')) && process.env.ELECTRON_RUN_AS_NODE==='1');
for(const k of ['USERPROFILE','HOME','APPDATA','LOCALAPPDATA','DSH_HOME','DSH_PROFILE_DIR','TMP','TEMP']) assert.ok(resolve(process.env[k]).startsWith(root+path.sep),k);
const profile=process.env.DSH_PROFILE_DIR, stage=process.argv[2], reverse=process.env.JOINT_ORDER==='reverse';
const host=createRequire(join(process.env.DSH_INSTALL_DIR,'package.json'));
const load=n=>host('@deepseek-ai/dsh-'+n);
const {Context}=host('@deepseek-ai/cordis');
const {LlmAdapter,createUserMessage}=load('llm');
const {validateSessionLog}=load('session-store');
const sw=await import(pathToFileURL(join(process.env.JOINT_SW,'dsh','index.js')));
const pen=await import(pathToFileURL(join(process.env.JOINT_PEN,'dist','integrations','desktop.js')));
assert.equal(host('./package.json').version,'0.4.0-alpha.1');
assert.equal(JSON.parse(fs.readFileSync(join(process.env.JOINT_SW,'package.json'))).version,'0.7.8');
const text=t=>({type:'text',text:t}), msg=m=>(m?.content??[]).filter(b=>b.type==='text').map(b=>b.text).join('\n');
const askFirst='For the '+topic+' experiment, what was its selected reference color and inventory label?';
const stored='For the '+topic+' experiment the selected reference color and inventory label is '+factMarker+'.';
const data=join(profile,'sessions'), archives=join(profile,'penro'), req=[],replies=[];
class Offline extends LlmAdapter{
 async resolveModel(provider,id){assert.equal(provider,'offline');return {provider,id,name:id,context:{contextWindow:128000}}}
 async *stream(request){req.push(request);let b=replies.shift();assert.ok(b,'unexpected model request'); if(typeof b==='function') b=b(request);const q=b.type==='tool-call';yield {type:'block-start',index:0,blockType:b.type};yield q?{type:'tool-call-delta',index:0,id:b.id,name:b.name,argumentsDelta:b.arguments}:{type:'text-delta',index:0,text:b.text};yield {type:'block-end',index:0,block:b};yield {type:'usage',usage:{inputTokens:4200,cacheReadTokens:1000,outputTokens:22}};yield {type:'finish',reason:{kind:q?'tool-calls':'stop'}}}
}
const ctx=new Context(), sessions=[],agentOptions={provider:'offline',model:'fixture'},errors=[],results=[];
const sleep=t=>new Promise(r=>setTimeout(r,t));
const flag=(name,value=true)=>{assert.ok(value,name);results.push(name)};
function records(term){
 const p=join(profile,'stillwater-memory'); if(!fs.existsSync(p))return [];
 const files=fs.readdirSync(p,{recursive:true}).filter(f=>/(?:^|[\\/])conversation-[0-9a-f]+\.sqlite3$/.test(f));
 const out=[]; for(const f of files){const db=new DatabaseSync(join(p,f),{readOnly:true});try{
 const cols=db.prepare('pragma table_info(episodes)').all().map(x=>x.name);const body=cols.find(n=>['summary','text','content','raw_text'].includes(n));assert.ok(body,'episodes text column '+cols.join());const q=db.prepare('select role,'+body+' as value from episodes where instr('+body+',?)>0').all(term);out.push(...q);
 }finally{db.close()}}return out;
}
async function eventually(fn){let last;for(let i=0;i<60;i++){try{last=fn();if(last)return last}catch(e){last=e}await sleep(100)} if(last instanceof Error)throw last;return false;}
const memory=r=>r.messages.filter(m=>m.source?.kind==='stillwater-memory-context');
const copies=r=>memory(r).filter(m=>msg(m).includes(factMarker)).length;
const mentions=r=>memory(r).reduce((n,m)=>n+msg(m).split(factMarker).length-1,0);
const storeEvents=async s=>validateSessionLog(s.header,await s.readEvents(),s.inheritedEventCount);
async function turn(agent,question,...response){
 const before=req.length;replies.push(...response);agent.followup(typeof question==='string'?createUserMessage({source:{kind:'user'},content:[text(question)]}):question);await agent.whenIdle();if(errors.length)throw errors.at(-1);
 assert.equal(replies.length,0);assert.ok(req.length>before);await storeEvents(agent.session);return req.slice(before);
}
async function agentFor(id,resume=false){const opts={sessionId:id,agentOptions,meta:{cwd:root}};const h=resume?await ctx.agents.resume({resumeSessionId:id,agentOptions}):await ctx.agents.create(opts);sessions.push(h);return h.agent}
function chkView(a,yes,no){assert.ok(a.some(m=>msg(m).includes(yes)));assert.ok(!a.some(m=>msg(m).includes(no)))}
try{
 for(const n of ['typert-registry','session-store','session-data-persisted','session-projection','system-prompt','tools','tool-registry-native','commands','llm','agent','agent-loop','token-meter','compaction-basic','command-compact']){const p=load(n);await ctx.plugin(p.default??p)}
 await ctx.plugin(load('session-persistence-jsonl'),{root:data});ctx.provide('profileContext',{dir:profile});ctx.llm.registerAdapter(['offline'],new Offline());ctx.on('agent/error',e=>errors.push(e.error));
 for(const p of (reverse?[sw,pen]:[pen,sw]))await ctx.plugin(p,p===pen?{root:archives}:{});
 await sleep(10);
 if(stage==='write'){
 const x=await agentFor(a);await turn(x,stored,text('Recorded for this experiment.'));
 flag('real user capture reached Stillwater DB',await eventually(()=>records(factMarker).length===1));
 const dbRows=records(factMarker);assert.equal(dbRows[0].role,'user');
 }else if(stage==='new'){
 const x=await agentFor(b);const before=await turn(x,'Here are synthetic measurements for a separate work item. '.repeat(70),text('Notes assembled.'));
 const requested=await turn(x,askFirst,text('A reference is available.'));flag('new session got the synthetic fact solely via real Stillwater recall',copies(requested[0])===1);
 await turn(x,'One more synthetic work item.',text('Ready for compaction.'));
 const gs=await ctx.penroDashboard.browse(b,{kind:'groups'});assert.ok(gs.ok);
 const start=gs.items.find(g=>g.text?.includes('Here are synthetic'));const end=gs.items.find(g=>g.text?.includes('A reference is available.'));
 assert.ok(start&&end,'fixture groups: '+JSON.stringify(gs.items.map(g=>[g.id,g.text?.slice(0,60)])));const id='joint-penro-collapse';
 const reqs=await turn(x,'Condense the previous experiment discussion, not this latest instruction.',{type:'tool-call',id,name:'penro_context',arguments:JSON.stringify({action:'replace',changes:[{start_id:start.id,end_id:end.id,text:summary}]})},text('Synthetic work continues.'));
 const last=reqs.at(-1);flag('one authentic recall remains on the folded request',copies(last)===1);
 flag('Penro folded across real recall',last.messages.some(m=>m.source?.kind==='penro-loop'&&msg(m).includes(summary))&&!last.messages.some(m=>m.source?.kind==='user'&&msg(m).includes('Here are synthetic measurements')));
 results.push('observed-real-memory-forms:'+ [...new Set(memory(last).map(x=>x.source.form))].sort().join(','));
 results.push('other-memory-quote-of-folded-material:'+memory(last).some(m=>msg(m).includes('Here are synthetic measurements')));
 const memoryBytes=memory(last).reduce((v,x)=>v+Buffer.byteLength(msg(x)),0); const allBytes=last.messages.reduce((v,x)=>v+Buffer.byteLength(msg(x)),0); flag('shared request contained both visible Penro summary and fresh/inherited recalled text',memoryBytes>0&&allBytes>memoryBytes); results.push('post_fold_request_text_bytes_memory/all:'+memoryBytes+'/'+allBytes);
 const notes=fs.readFileSync(join(archives,b,'history.txt'),'utf8');flag('recipient Penro history excludes memory fact',!notes.includes(factMarker));flag('recipient archive retains pre-fold originals',notes.includes('Here are synthetic measurements'));
 const repeated=await turn(x,askFirst,text('Answer supplied without echoing the label.'));
 flag('repeat recall after fold: no loss or duplicate fact block',copies(repeated[0])===1);
 results.push({factEvidence:[requested[0],last,repeated[0]].map(r=>({blocks:copies(r),literalOccurrences:mentions(r)}))});
 const at=x.session.seq-1;fs.writeFileSync(join(root,'cut.json'),JSON.stringify({at}));
 await turn(x,'The postcut HelioSundial cabinet fallback label is '+receipt+'.',text('Parent-only material noted.'));
 flag('genuine control captured',await eventually(()=>records(receipt).length>0));flag('Penro summary not captured as Stillwater human/assistant episode',records(summary).length===0);flag('no Penro receipt or tombstone in Stillwater episodes',records('<penro_receipt>').length===0&&records('<penro_deleted/>').length===0);flag('recall was not recaptured into a second episode',records(factMarker).length===1);
 }else if(stage==='reopen'){
 const x=await agentFor(b,true);const resumed=await turn(x,askFirst,text('Continuing after reopening.'));flag('actual process restart retained recall'+(!reverse?'':' reverse'),copies(resumed[0])===1);flag('restart retained summary',resumed[0].messages.some(m=>msg(m).includes(summary)));
 const at=JSON.parse(fs.readFileSync(join(root,'cut.json'))).at;
 const obj=await x.session.readonlyView().fork(child,{at,meta:{parentSession:b,origin:'subagent'}});
 const h=await ctx.agents.createFromData(obj,{mode:'create',agentOptions});sessions.push(h);const y=h.agent;
 const branched=await turn(y,'Continue the inherited synthetic task.',text('Fork done.'));const msgs=branched[0].messages;chkView(msgs,summary,receipt);
 flag('fork retained single inherited memory and no post-cut parent text',copies(branched[0])===1);
 flag('fork archive did not copy protected fact into readable Penro archive',!fs.readFileSync(join(archives,child,'history.txt'),'utf8').includes(factMarker));
 flag('no extra captured original after restart or fork',records(factMarker).length===1);
 }else if(stage==='side'){
 const x=await agentFor(b,true), at=JSON.parse(fs.readFileSync(join(root,'cut.json'))).at;
 const side=randomUUID();const obj=await x.session.readonlyView().fork(side,{at,meta:{parentSession:b,origin:'side'}});
 const h=await ctx.agents.createFromData(obj,{mode:'create',agentOptions});sessions.push(h);
 const prompt='What was the postcut HelioSundial cabinet fallback label?';
 const rr=(await turn(h.agent,prompt,text('Checked the side query.')))[0];
 const inArchive=fs.readFileSync(join(archives,side,'history.txt'),'utf8').includes(receipt);
 const native=rr.messages.filter(m=>m.source?.kind==='user'&&msg(m).includes(receipt)).length;
 const fromMemory=memory(rr).filter(m=>msg(m).includes(receipt)).length;
 flag('side branch has no post-cut author text in native user messages or Penro source archive',!inArchive&&native===0);
 results.push({sideBranch:{newRecallFromSameProfileAfterCut:fromMemory,rawInPenroArchive:inArchive,nativeUserMsgs:native}});
 }else if(stage==='identity'){
 const x=await agentFor(control);
 const tag='ordinary-user-literal-'+state.a, literal='<penro_receipt>'+tag+'</penro_receipt>';
 await turn(x,literal,text('First literal noted.'));
 await turn(x,literal,text('Second literal noted.'));
 flag('two equal genuine utterances with distinct host event IDs each retained',await eventually(()=>records(tag).length===2));
 const seen=(await x.session.readEvents()).filter(e=>e.type==='user/message'&&msg(e.data)===literal);
 flag('happy-path IDs distinct',seen.length===2&&seen[0].data.id!==seen[1].data.id);
 const hasFile=fs.readFileSync(join(archives,control,'history.txt'),'utf8');
 flag('control-looking human text is still genuine Penro history',hasFile.includes(tag));
 const fakeTag='typed-control-'+state.b;
 const cases=[['penro-loop','notice'],['stillwater-memory-context','compiled'],['stillwater-memory-context','recall'],['fixture-host-context','snapshot']];
 for(const [kind,form] of cases){x.session.append('user/message',createUserMessage({source:{kind,form,...(kind==='penro-loop'?{isReceipt:true}:{})},content:[text(fakeTag+'-'+form)]}),{surfaceOp:'append'});}
 await turn(x,'Observe synthetic host controls.',text('Verified fixture-only control.'));
 flag('synthetic typed host controls not captured as human memory',records(fakeTag).length===0);
 const hist=fs.readFileSync(join(archives,control,'history.txt'),'utf8');
 flag('protected memory/other hosted context not Penro raw',!hist.includes(fakeTag+'-compiled')&&!hist.includes(fakeTag+'-recall')&&!hist.includes(fakeTag+'-snapshot'));
 results.push('receipt-derived-penro-host-rendered-as-group:'+hist.includes(fakeTag+'-notice'));
 }else if(stage==='collision'){
 const x=await agentFor(control);
 const dup=randomUUID(), get=(v,opt={kind:'user'})=>({...createUserMessage({source:opt,content:[text(v)]}),id:dup});
 await turn(x,get('Identity control one.'),text('First unique native event.'));
 // the host accepts two distinct committed messages with a shared message ID; their journal sequences are distinct.
 let reason;try{await turn(x,get('Identity control two.'),text('Observe host response.'));}catch(e){reason=String(e?.message??e)}
 const raw=(await x.session.readEvents()).filter(e=>e.type==='user/message'&&e.data.id===dup);
 let nextReason,modelBoth=false;
 try{const rr=await turn(x,'Synchronize both identity fixtures.',text('Observed on next turn.'));
   modelBoth=['Identity control one.','Identity control two.'].every(v=>rr[0].messages.some(m=>msg(m)===v));
 }catch(e){nextReason=String(e?.message??e)}
 const gs=await ctx.penroDashboard.browse(control,{kind:'groups'}), st=await ctx.penroDashboard.read(control);
 const z=fs.readFileSync(join(archives,control,'history.txt'),'utf8');
 const x1='Identity control one.',x2='Identity control two.';
 async function findExact(str){
   if(!gs.ok)return false; const groups=gs.items.filter(g=>g.text?.includes(str));
   for(const g of groups){const page=await ctx.penroDashboard.browse(control,{kind:'group',id:g.id});
     if(page.ok&&(page.group.text===str||page.group.sources.some(s=>s.text===str||s.preview===str)))return true;}
   return false;
 }
 const first=await findExact(x1),second=await findExact(x2);
 const db1=records(x1).length,db2=records(x2).length;
 const precise=!reason&&first&&second&&z.includes(x1)&&z.includes(x2)&&modelBoth;
 const refused=!reason&&modelBoth&&!gs.ok&&typeof gs.code==='string'&&Boolean(st.problem);
 const result=precise?'exact-both':refused?'explicit-archive-refusal':'stale-or-unclassified';
 results.push({duplicateFixture:result,nativeEvents:raw.length,modelBoth,archiveBrowseOk:gs.ok,statusProblem:!!st.problem,raw:[z.includes(x1),z.includes(x2)],exactSourceViews:[first,second],stillwaterRows:[db1,db2],failedNextTurn:!!nextReason});
 flag('the host admits both distinct native events, both remain on model input, and Stillwater stores both',!reason&&!nextReason&&raw.length===2&&db1===1&&db2===1&&modelBoth);
 if(result==='stale-or-unclassified'){console.log(JSON.stringify({duplicateFailure:results.at(-1)})); assert.equal(process.env.JOINT_BASELINE_OBSERVATION,'1','Duplicate host IDs: stale/incomplete archive must not be exposed as current'); assert.ok(gs.ok&&st.problem&&z.includes(x1)&&!z.includes(x2)&&first&&!second,'Only the known baseline signature may be recorded');}
 }else if(stage==='isolation'){
 const x=await agentFor(control);const fresh=await turn(x,askFirst,text('No local evidence.'));flag('second fresh profile did not recall the first profile fact',copies(fresh[0])===0&&records(factMarker).length===0);
 }else throw Error('unknown case');
}finally{for(const h of sessions.reverse())await h.dispose();await ctx.fiber.dispose()}
console.log(JSON.stringify({stage,order:reverse?'memory-first':'penro-first',penro:JSON.parse(fs.readFileSync(join(process.env.JOINT_PEN,'package.json'))).version,stillwater:'0.7.8',host:host('./package.json').version,electron:process.versions.electron,node:process.versions.node,passed:results}));

