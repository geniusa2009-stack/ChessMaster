from github_release import *
from range_bytes import atomic_json,fetch_range
import shutil,re,fcntl
from concurrent.futures import ThreadPoolExecutor
import argparse
p=argparse.ArgumentParser(description='Resumable bounded-disk HTTP Range to GitHub Releases transfer')
p.add_argument('--source-id',required=True);p.add_argument('--url',required=True);p.add_argument('--work',type=Path,required=True);p.add_argument('--release-tag',help='Explicit tag for a new upstream snapshot; existing snapshots are never overwritten');args=p.parse_args()
work=args.work;work.mkdir(parents=True,exist_ok=True)
lock=(work/'.range-upload.lock').open('a')
fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
save_state=atomic_json
sources=[(args.source_id,args.url)]
reserve=1288490189
for source,url in sources:
 probe=requests.get(url,headers={'Range':'bytes=0-0','Accept-Encoding':'identity'},stream=True,timeout=(30,60))
 if probe.status_code==429:
  retry=probe.headers.get('Retry-After','unspecified');probe.close()
  raise RuntimeError('Source rate limited during probe; Retry-After='+retry+'; source left pending')
 assert probe.status_code==206,'Range unsupported; source left pending'
 cr=probe.headers.get('Content-Range','');match=re.fullmatch(r'bytes 0-0/(\d+)',cr);assert match
 total=int(match[1]);validator=probe.headers.get('ETag') or probe.headers.get('Last-Modified');assert validator
 assert len(probe.content)==1;probe.close()
 statefile=work/(source+'-chunks.json')
 if statefile.exists():
  m=json.loads(statefile.read_text());assert m['total_original_size']==total and m['validator']==validator
 else:
  free=shutil.disk_usage(work).free;chunk=min(256*1024**2,max(0,(free-reserve)//4));chunk=(chunk//(1024**2))*1024**2
  assert chunk>=64*1024**2,'Disk safety reserve prevents transfer'
  m={'schema_version':'chessmaster-byte-chunks-v1','source':url,'source_id':source,'validator':validator,'total_original_size':total,'chunk_size':chunk,'chunks':[],'complete':False,'redistribution_status':'CC0-1.0','rights_evidence':'https://database.lichess.org/'}
 count=(total+m['chunk_size']-1)//m['chunk_size'];assert count<895
 rel=release('ChessMaster-Raw-Archives',args.release_tag or 'raw-'+source+'-r2');existing=assets(rel);m['release_url']=rel['html_url'];m['total_chunks']=count
 planned={f'{source}.part-{i:05d}' for i in range(count)}|{statefile.name}
 assert len(set(existing)|planned)<900,'Release asset plan exceeds safety margin'
 if statefile.exists():assert json.loads(statefile.read_text()).get('release_url',rel['html_url'])==rel['html_url'],'Release identity changed'
 # Persist the pinned source before downloading, including on the first run.
 save_state(statefile,m)
 overall=hashlib.sha256();offset=0
 def transfer(i):
  start=i*m['chunk_size'];end=min(total,start+m['chunk_size'])-1;name=f'{source}.part-{i:05d}';p=work/(name+'.tmp')
  if shutil.disk_usage(work).free-(end-start+1)<reserve:raise RuntimeError('Disk reserve reached')
  if p.exists() and not p.with_suffix('.prefix.json').exists():
   p.rename(p.with_suffix('.unvalidated-'+str(p.stat().st_mtime_ns)))
  for attempt in range(5):
   try:
    fetch_range(url,p,start,end,total,validator)
    got=p.stat().st_size;assert got==end-start+1;break
   except Exception as error:
    if 'Source rate limited' in str(error):raise
    if attempt==4:raise
    time.sleep(5*(attempt+1))
  a=upload(rel,p,name,existing);a.update(order=i,start=start,end=end)
  return i,a,p,got
 # A single transfer avoids multiplying requests against the source's limits.
 with ThreadPoolExecutor(max_workers=1) as pool:
  for batch in range(0,count):
   for i,a,p,got in pool.map(transfer,range(batch,min(batch+1,count))):
    with p.open('rb') as f:
     while b:=f.read(4*1024**2):overall.update(b)
    if i<len(m['chunks']):assert m['chunks'][i]['sha256']==a['sha256']
    else:m['chunks'].append(a)
    save_state(statefile,m);p.unlink();p.with_suffix('.prefix.json').unlink(missing_ok=True);offset+=got
    print(source,'verified chunk',i+1,'/',count,'bytes',offset,flush=True)
 assert offset==total and len(m['chunks'])==count
 remote=assets(rel)
 for a in m['chunks']:assert remote[a['name']]['digest']=='sha256:'+a['sha256'] and remote[a['name']]['size']==a['size']
 m.update(complete=True,sha256=overall.hexdigest(),integrity='Full ordered source byte stream SHA-256; every remote chunk matches source bytes by GitHub SHA-256 digest. Equivalent full-object integrity by contiguous ranges, pinned validator, exact total length, and per-chunk remote checksums.')
 save_state(statefile,m);upload(rel,statefile,existing=remote)
 print('COMPLETE ARCHIVE',source,total,m['sha256'],flush=True)
