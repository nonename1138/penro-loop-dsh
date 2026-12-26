/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPiExtension } from '../integrations/pi.ts';
import type { PenroLoop, HostOptions } from '../src/spi.ts';
import { session } from './session.ts';

const A = {provider:'provider',id:'deepseek-v4-flash[128K]',contextWindow:128000, cost:undefined as HostOptions['cost']};
const B = {provider:'provider',id:'gemini-2.5-pro-2025-06-17[1m]',contextWindow:300000,cost:undefined as HostOptions['cost']};
const C = {provider:'provider',id:'arbitrary-fictional[32k]',contextWindow:32000,cost:{input:7,cacheRead:.7,output:14,cacheWrite:8.4}};
test('Combined Pi test: reserve, alias card, pricing cliff and cache metrics survive actual hook calls and session changes', t=>{
 const o=session(t); const hooks:Record<string,Function>={}; const statuses:string[]=[];
 let core!:PenroLoop, id='one'; const ctx={cwd:o.workspace,sessionManager:{getSessionId:()=>id},model:{...A},ui:{setStatus:(_key:string,v:string)=>statuses.push(v)}};
 createPiExtension({agentDir:o.workspace,onCore:c=>{core=c;},tokenEstimator:s=>s.length})({
  on:(k:string,fn:Function)=>hooks[k]=fn, registerTool:()=>{}, getSettings:()=>({compaction:{reserveTokens:19000, modelOverrides:{
   ['provider/'+A.id]:{reserveTokens:33000}, ['provider/'+B.id]:{reserveTokens:60000}
  }}})
 });
 hooks.session_start({},ctx);
 const first=core; const policy=()=>core['engine']['policy']!;
 const cfg=()=>policy()['cfg'];
 core.sync([{id:'a',role:'assistant',content:'evidence'}, {id:'b',role:'user',content:'question'}]);
 assert.deepEqual(cfg().rates,[.15,.003,.6]); assert.equal(cfg().usableWindow,95000);
 const m={role:'assistant',content:'first',usage:{input:100,cacheRead:400,cacheWrite:0,output:20}};
 hooks.message_end({message:m},ctx); hooks.turn_end({message:m},ctx);
 assert.equal(core.status().requests,1); assert.equal(core.status().cacheHitRate,.8);
 const stable=policy();
 hooks.model_select({model:B},ctx); // model selection carries newer model, before mock ctx reflects selection
 assert.equal(cfg().cliff,200000); assert.equal(cfg().usableWindow,240000);
 assert.deepEqual(cfg().rates,[1.25,.125,10]); assert.equal(policy(),stable);
 ctx.model={...B};
 const partial={role:'assistant',content:'second',usage:{input_tokens:500,output_tokens:10}};
 hooks.message_end({message:partial},ctx); hooks.turn_end({message:partial},ctx);
 assert.equal(policy(),stable); assert.equal(core,first); assert.equal(cfg().usableWindow,240000);
 assert.equal(core.status().requests,2); assert.equal(core.status().cacheObservedRequests,1);
 assert.equal(core.status().cacheObservedInput,500); assert.equal(core.status().cacheHitRate,.8);
 assert.match(statuses.at(-1)! , /cache 80% \(1\/2 metered\)/);
 hooks.model_select({model:C},ctx); ctx.model={...C};
 assert.equal(cfg().cliff,undefined); assert.equal(cfg().usableWindow,13000);
 assert.deepEqual(cfg().rates,[7,.7,14]); assert.equal(cfg().cacheWriteMultiplier,1.2);
 const zero={role:'assistant',content:'third',usage:{input:500,cacheRead:0,cacheWrite:0,output:1}};
 hooks.message_end({message:zero},ctx); hooks.turn_end({message:zero},ctx);
 assert.equal(core.status().cacheObservedRequests,2); assert.equal(core.status().cacheObservedInput,1000);
 assert.equal(core.status().requests,3); assert.equal(core.status().cacheHitRate,.4);
 assert.deepEqual(core.find(['evidence'])[0].id, core.view()[0].id);
 id='child'; hooks.model_select({model:A},ctx); assert.equal(core,first); assert.equal(cfg().usableWindow,13000);
 ctx.model={...A};hooks.session_start({},ctx); assert.notEqual(core,first); assert.equal(core.status().requests,0);
 assert.equal(core.status().cacheObservedInput,0); assert.equal(first.status().cacheObservedInput,1000);
});

test('Explicit windows and rates retain precedence at both start and announced model switch', t=>{
 const o=session(t); const hooks:Record<string,Function>={}; let core!:PenroLoop;
 const ctx={cwd:o.workspace,sessionManager:{getSessionId:()=>o.session},model:{...A}};
 createPiExtension({agentDir:o.workspace,onCore:c=>{core=c;},usableWindow:3333,reserveTokens:1000,priceRates:[3,.2,9],cacheWriteMultiplier:1.8})({
  on:(k:string,fn:Function)=>hooks[k]=fn, registerTool:()=>{}, getSettings:()=>({compaction:{reserveTokens:30000}})
 });
 hooks.session_start({},ctx);
 const cfg=()=>core['engine']['policy']!['cfg'];
 core.status();
 assert.equal(cfg().usableWindow,3333); assert.deepEqual(cfg().rates,[3,.2,9]);
 hooks.model_select({model:C},ctx);ctx.model={...C};
 assert.equal(cfg().usableWindow,3333); assert.deepEqual(cfg().rates,[3,.2,9]); assert.equal(cfg().cacheWriteMultiplier,1.8);
});
