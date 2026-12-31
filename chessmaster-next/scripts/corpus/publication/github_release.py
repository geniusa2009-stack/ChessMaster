import requests,subprocess,time,hashlib,json,os
from urllib.parse import urlencode,urlsplit
from pathlib import Path
OWNER='geniusa2009-stack'
HEAD={'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}
def request(method,url,**kw):
 # Use the authenticated CLI transport for API metadata. This also avoids
 # platform-specific Python TLS/proxy routing differences without logging auth.
 if urlsplit(url).hostname in ('api.github.com','uploads.github.com'):
  params=kw.pop('params',None)
  if params:url+=('?' if '?' not in url else '&')+urlencode(params)
  payload=kw.pop('json',None)
  body=kw.pop('data',None);headers=kw.pop('headers',{})
  for attempt in range(5):
   cmd=['gh','api','--method',method,url]
   if payload is not None:cmd+=['--input','-']
   elif body is not None:cmd+=['--input',str(body.name)]
   for key,value in headers.items():
    if key.lower()!='authorization':cmd+=['-H',key+': '+value]
   try:result=subprocess.run(cmd,input=json.dumps(payload) if payload is not None else None,capture_output=True,text=True,timeout=600)
   except subprocess.TimeoutExpired as error:raise RuntimeError('GitHub CLI request timed out; reconcile remote asset before retry') from error
   if result.returncode==0:
    response=requests.Response();response.status_code=200;response._content=result.stdout.encode();return response
   if 'HTTP 404' in result.stderr:raise RuntimeError('GitHub API HTTP 404')
   if 'HTTP 422' in result.stderr:raise RuntimeError('GitHub API HTTP 422; reconcile existing asset')
   if attempt==4:raise RuntimeError('GitHub CLI API request failed: '+method+' '+url.split('?')[0])
   time.sleep(min(30,2**attempt))
 raise ValueError('Expected GitHub API or upload host')
def release(repo,tag):
 base=f'https://api.github.com/repos/{OWNER}/{repo}'
 try:return request('GET',base+'/releases/tags/'+tag).json()
 except RuntimeError as error:
  if str(error)!='GitHub API HTTP 404':raise
 return request('POST',base+'/releases',json={'tag_name':tag,'name':tag,'body':'Existing ChessMaster data. Per-asset SHA-256 and provenance are recorded in the release manifest. Rights unresolved unless explicitly documented. Original artifacts preserved.','draft':False,'prerelease':False}).json()
def assets(rel):
 out=[];page=1
 while True:
  batch=request('GET',rel['assets_url'],params={'per_page':100,'page':page}).json();out+=batch
  if len(batch)<100:return {a['name']:a for a in out}
  page+=1
def sha(path):
 h=hashlib.sha256()
 with open(path,'rb') as f:
  while b:=f.read(4*1024**2):h.update(b)
 return h.hexdigest()
def upload(rel,path,name=None,existing=None):
 path=Path(path);name=name or path.name;digest=sha(path);size=path.stat().st_size
 assert size<2*1024**3
 if existing and name in existing:a=existing[name]
 else:
  if existing is not None and len(existing)>=899:raise RuntimeError('Release asset safety margin reached')
  url=rel['upload_url'].split('{')[0]
  try:
   with path.open('rb') as f:
    a=request('POST',url,params={'name':name},headers={**HEAD,'Content-Type':'application/octet-stream','Content-Length':str(size)},data=f).json()
  except RuntimeError:
   # A lost response may follow a successful upload. Reconcile by immutable
   # name and digest instead of deleting or overwriting an existing asset.
   found=assets(rel).get(name)
   if found is None:raise
   a=found
 assert a['size']==size,(name,'size mismatch')
 if a.get('digest')!='sha256:'+digest:raise RuntimeError(name+': remote checksum missing or mismatched')
 return {'name':name,'size':size,'sha256':digest,'id':a['id'],'api_url':a['url'],'download_url':a['browser_download_url'],'remote_digest':a['digest'],'verified':True}
def download(a,path):
 if urlsplit(a['api_url']).hostname!='api.github.com':raise ValueError('Expected GitHub API asset URL')
 if Path(path).is_file() and sha(path)==a['sha256']:return
 with open(path,'wb') as f:
  result=subprocess.run(['gh','api',a['api_url'],'-H','Accept: application/octet-stream'],stdout=f,stderr=subprocess.PIPE)
 if result.returncode:raise RuntimeError('GitHub asset download failed')
 assert sha(path)==a['sha256'],'Downloaded SHA mismatch'
