/**
 * Offline, conservative rollback to the journal format of upstream 5a6ffa4.
 * Stop all writers; keep a separate full backup. No source mutation, no overwrite.
 * node scripts/export-v1-session.mjs [--dry-run] SOURCE_DIRECTORY NEW_DIRECTORY
 * Deliberately refuses forks, evidence-bearing summaries, nonempty external blobs,
 * unknown sidecars, symlinks and path-dependent references. Use the current reader for those.
 */
import {createReadStream,openSync,closeSync,readSync,writeFileSync,fsyncSync,fstatSync,realpathSync,lstatSync,
  mkdirSync,readdirSync,linkSync,unlinkSync,copyFileSync,chmodSync} from 'node:fs';
import path, {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {journalEvents} from '../src/journal-io.ts';

const fail=s=>{throw Error(s)};
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join('/');
// relative() returns an absolute path when Windows volumes differ.
export function pathWithin(root, candidate, dialect=path) {
  const rel=dialect.relative(root,candidate);
  return rel==='' || (!dialect.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+dialect.sep));
}
const keys=(obj,allowed)=>Object.keys(obj).every(k=>allowed.includes(k));
// An old reader silently ignores extra fields on a known record. Never export a
// layout (or a future extension) whose meaning that reader cannot reproduce.
const recordKeys={fact:['kind','key','node'],original:['kind','id','key'],version:['kind','value'],
  adopt:['kind','version'],live:['kind','value'],'live-delta':['kind','value']};
// Match on decoded field strings, not the serialized (escaped) bytes used for hashes.
// Lexical matching only, never used as a filesystem destination. Collapsing repeated
// separators also recognizes paths quoted inside embedded JSON text.
const portablePath = text => {
  const slashes=text.replace(/[\\\\/]+/g,'/');
  return process.platform === 'win32' ? slashes.toLowerCase() : slashes;
};
function archiveReference(value, sourceRoot) {
  if (typeof value === 'string') {
    if (/<penro_directory>|@@json-layout |@@continued /.test(value)) return true;
    const path = portablePath(value);
    return path.includes(sourceRoot) ||
      /(?:history\.txt:|tool-out\/|\.penro\/|(?:^|\/)catalog\/)/.test(path);
  }
  if (Array.isArray(value)) return value.some(item => archiveReference(item,sourceRoot));
  return value !== null && typeof value === 'object' && Object.entries(value).some(
    ([key,item]) => archiveReference(key,sourceRoot) || archiveReference(item,sourceRoot));
}
export async function exportV1Session(source,destination,dryRun=false) {
  if(lstatSync(source).isSymbolicLink())fail('Use the real source directory, not a symlink.');
  source=realpathSync(source);
  const sourceRoot=portablePath(source);
  destination=join(realpathSync(dirname(resolve(destination))),basename(resolve(destination)));
  if(pathWithin(source,destination)||pathWithin(destination,source)||lstatSync(destination,{throwIfNoEntry:false}))
    fail('Use a new, nonexistent directory outside the source; never replace an existing destination.');
  // A refusal leaves no target directory. A second pass also rechecks the stopped source while copying.
  if(!dryRun) await exportV1Session(source,destination,true);
  const inputs=new Map();
  function take(name) {
    const p=join(source,name), st=lstatSync(p);
    if(st.isSymbolicLink()||(!st.isDirectory()&&!st.isFile()))fail('Unsupported archive entry: '+name);
    inputs.set(name,stamp(st));return st;
  }
  for(const name of readdirSync(source)) {
    const st=take(name);
    if(['catalog','tool-out'].includes(name)){
      if(!st.isDirectory()||readdirSync(join(source,name)).length)fail('Cannot safely downgrade nonempty archive assets: '+name);
    } else if(!['history.jsonl','active.json','history.txt','.penro-writer.sqlite'].includes(name)||!st.isFile())
      fail('Unknown archive entry: '+name);
  }
  const journal=join(source,'history.jsonl');if(!inputs.has('history.jsonl'))fail('Missing history.jsonl');
  const src=openSync(journal,'r'), size=fstatSync(src).size, last=Buffer.alloc(1), tempName='.incomplete-'+randomUUID();
  const tmp=join(destination,tempName);let out, createdTemp=false;
  try {
    if(size&&(readSync(src,last,0,1,size-1)!==1||last[0]!==10))fail('Unterminated source; reopen safely with current reader first.');
    // Create exclusively. Keep the journal under a temporary name until every check succeeds.
    if(!dryRun){mkdirSync(destination,{mode:0o700});out=openSync(tmp,'wx',0o600);createdTemp=true;}
    const facts=new Map(),ids=new Set(),versions=new Set();let base=[],session,events=0,bytes=0;
    if(size) {
      const input=createReadStream(journal,{fd:src,autoClose:false,start:0,end:size-1});
      for await(const line of createInterface({input,crlfDelay:Infinity})) {
        if(!line)continue;
        const record=JSON.parse(line);
        if(record && Object.hasOwn(record,'penroJournalBatch') && !keys(record,['penroJournalBatch','events']))
          fail('Unsupported journal record fields.');
        for(let e of journalEvents(record)) {
          if(!e || !Object.hasOwn(recordKeys,e.kind) || !keys(e,recordKeys[e.kind]))
            fail('Unknown journal event or unsupported journal record fields.');
          if(e.kind==='fact'){
            const n=e.node, body=JSON.stringify(n);
            if(!keys(n,['id','sources','messages','text','complete','commit','hostKey'])||archiveReference(n,sourceRoot))
              fail('Cannot preserve evidence or path-dependent content in the legacy reader.');
            if(createHash('sha256').update(body).digest('hex')!==e.key)fail('Revision mismatch');
            facts.set(e.key,n.id);ids.add(n.id);
          }else if(e.kind==='original'){
            if(facts.get(e.key)!==e.id)fail('Invalid original fact');
          }else if(e.kind==='version'){
            if(e.value.meta.origin||!keys(e.value.meta,['session','nextId','base','edits','omittedCalls','receipts'])||
                (e.value.parent&&!versions.has(e.value.parent))||!Object.entries(e.value.refs).every(([id,k])=>facts.get(k)===id))
              fail('Unsupported fork, version metadata or dangling revision.');
            versions.add(e.value.id);
          }else if(e.kind==='adopt'){
            if(!versions.has(e.version))fail('Unknown adopted version');
          }else if(e.kind==='live'||e.kind==='live-delta'){
            const d=e.value;
            if((session!==undefined&&session!==d.session)||!Number.isSafeInteger(d.nextId)||d.nextId<1)fail('Invalid session');
            if(e.kind==='live')base=[];
            const keep=e.kind==='live'?0:d.keep, add=e.kind==='live'?d.base:d.append;
            if(!Number.isSafeInteger(keep)||keep<0||keep>base.length||!Array.isArray(add)||!add.every(id=>ids.has(id)))fail('Invalid prefix delta');
            base.length=keep;for(const id of add)base.push(id);session=d.session;
            e={kind:'live',value:{session,nextId:d.nextId,base}};
          }else fail('Unknown journal event');
          const encoded=JSON.stringify(e)+'\n';events++;bytes+=Buffer.byteLength(encoded);if(!dryRun)writeFileSync(out,encoded);
        }
      }
    }
    // Normal stopped sessions may have an existing readable projection, but never copy the writer lock or stale active.json.
    const copy=inputs.has('history.txt');
    if(!dryRun&&copy) {copyFileSync(join(source,'history.txt'),join(destination,'history.txt'),1);chmodSync(join(destination,'history.txt'),0o600);}
    if(readdirSync(source).length!==inputs.size||[...inputs].some(([k,v])=>stamp(lstatSync(join(source,k)))!==v))fail('Source changed; stop writers first.');
    if(!dryRun) {
      for(const n of ['catalog','tool-out'])if(inputs.has(n))mkdirSync(join(destination,n),{mode:0o700});
      fsyncSync(out);closeSync(out);out=undefined;linkSync(tmp,join(destination,'history.jsonl'));
    }
    return {dryRun,events,expandedJournalBytes:bytes,includesReadableProjection:copy,sourceJournalBytes:size};
  } finally {
    if(out!==undefined)closeSync(out);closeSync(src);if(createdTemp)unlinkSync(tmp);
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2),dry=args[0]==='--dry-run';if(dry)args.shift();
  if(args.length!==2)fail('Usage: node scripts/export-v1-session.mjs [--dry-run] SOURCE_DIRECTORY NEW_DIRECTORY');
  console.log(await exportV1Session(args[0],args[1],dry));
}
