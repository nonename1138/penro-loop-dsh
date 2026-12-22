"""Run only in fresh synthetic profiles. Both plugins must already be trusted local release code, not session stores."""
import argparse,os,pathlib,subprocess,json,tempfile,uuid,sys,hashlib
from pathlib import Path
ap=argparse.ArgumentParser()
for opt in ('electron','install','memory','penro'):ap.add_argument('--'+opt,type=Path,required=True)
ap.add_argument('--order',choices=['normal','reverse'],default='normal')
ap.add_argument('--only',choices=['identity','collision'])
ap.add_argument('--observe-known-baseline',action='store_true',help='record known baseline loss instead of failing; never use in a release gate')
ap.add_argument('--report',type=Path,help='create new JSON result, without a filesystem inventory')
args=ap.parse_args()
if args.report and args.report.exists():ap.error('refusing to overwrite report')
outputs=[]
assert (args.memory/'package.json').is_file() and json.loads((args.memory/'package.json').read_text(encoding='utf8'))['name']=='@local-evidence/dsh-memory'
assert (args.penro/'package.json').is_file() and json.loads((args.penro/'package.json').read_text(encoding='utf8'))['name']=='penro-loop'
assert (args.penro/'dist/integrations/desktop.js').is_file()
temp=tempfile.TemporaryDirectory(prefix='pj-');base=Path(temp.name).resolve()
(base/'JOINT-QA-ISOLATED').touch()
state={k:str(uuid.uuid4()) for k in ['a','b','child','control']}
state.update(factMarker='marigold-'+uuid.uuid4().hex[:8],topic='Capillary Fen Atlas',summary='Summary-only artifact '+uuid.uuid4().hex[:14],receipt='Parent shadow '+uuid.uuid4().hex[:14])
(base/'fixture.json').write_text(json.dumps(state))

for stage in ([args.only] if args.only else ['write','new','reopen','side','isolation','identity','collision']):
 profile=base/('q' if stage=='isolation' else 'i' if stage=='identity' else 'c' if stage=='collision' else 'p')
 data={k:base/k.lower() for k in ('APPDATA','LOCALAPPDATA','HOME','TEMP','TMP','TMPDIR','USERPROFILE','DSH_HOME')}
 data['DSH_PROFILE_DIR']=profile
 for v in data.values(): v.mkdir(parents=True,exist_ok=True)
 env={k:os.environ[k] for k in ('SYSTEMROOT','WINDIR','COMSPEC','SYSTEMDRIVE','PATHEXT') if k in os.environ}
 env.update({k:str(v) for k,v in data.items()})
 env.update(PATH=os.pathsep.join([str(Path(sys.executable).parent),str(Path(env['SYSTEMROOT'])/'System32'),env['SYSTEMROOT']]),ELECTRON_RUN_AS_NODE='1',STILLWATER_DSH_PYTHON=sys.executable,
            DSH_INSTALL_DIR=str(args.install.resolve()),JOINT_PEN=str(args.penro.resolve()),JOINT_SW=str(args.memory.resolve()),JOINT_ORDER=args.order,JOINT_BASELINE_OBSERVATION='1' if args.observe_known_baseline else '0')
 child=subprocess.run([str(args.electron.resolve()),str(Path(__file__).with_name('joint.mjs')),stage],env=env,cwd=base,timeout=100,capture_output=True,encoding='utf8',errors='replace')
 print(child.stdout,end='');print(child.stderr,file=sys.stderr,end='')
 if child.returncode:sys.exit(child.returncode)
 outputs.extend(json.loads(line) for line in child.stdout.splitlines() if line.lstrip().startswith('{'))
if args.report:
 h=hashlib.sha256()
 for f in sorted((args.penro/'dist').rglob('*.js')):
  h.update(f.relative_to(args.penro).as_posix().encode());h.update(b'\0');h.update(f.read_bytes());h.update(b'\0')
 with args.report.open('x',encoding='utf8') as fp:json.dump(dict(baseline_observation=args.observe_known_baseline,dist_js_sha256=h.hexdigest(),outcomes=outputs),fp,indent=2)
temp.cleanup()

