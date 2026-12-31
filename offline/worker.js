// Each install owns a new namespace. The active worker stays in control until
// every required file has been verified and the old clients have closed.
'use strict';
const scope = self.registration.scope;
const prefix = 'cm-shell-' + new URL(scope).pathname + '-';
const name = prefix + VERSION;
const url = path => new URL(path, scope).href;
const required = new Map(Object.entries(FILES.local).map(([file,sha])=>[url(file),sha]));
const external = new Set(FILES.cdn);
const font = key => key.startsWith('https://fonts.gstatic.com/');
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), x=>x.toString(16).padStart(2,'0')).join('');

async function download(key) {
  const ctl = new AbortController();
  const timer = setTimeout(()=>ctl.abort(),25000);
  try {
    const res = await fetch(key, {cache:'reload',credentials:'omit',signal:ctl.signal});
    if (!res.ok || res.type==='opaque') throw Error('Unavailable: '+key);
    const bytes = await res.arrayBuffer();
    const mime = res.headers.get('content-type') || '';
    if (!bytes.byteLength || bytes.byteLength>6*1024*1024 ||
        (key.endsWith('.js') && !/javascript|ecmascript/i.test(mime)) ||
        (key.endsWith('.svg') && !mime.includes('svg')) ||
        (key.endsWith('.css') && !mime.includes('css')) ||
        (!required.has(key) && mime.includes('text/html'))) throw Error('Unexpected asset: '+key);
    const sha = await hash(bytes);
    if (required.has(key) && required.get(key)!==sha) throw Error('Mixed release: '+key);
    return new Response(bytes,{headers:{'Content-Type':mime,'X-CM-Hash':sha}});
  } finally {clearTimeout(timer);}
}

async function install(){
  const cache = await caches.open(name);
  const keys = [...required.keys(),...external];
  let bytes=0;
  async function save(key){
    const response=await download(key);
    const content=await response.clone().arrayBuffer();
    bytes+=content.byteLength;
    if (bytes>16*1024*1024) throw Error('Shell size limit');
    if(key.startsWith('https://fonts.googleapis.com/')){
      const fonts=new Set(Array.from(new TextDecoder().decode(content).matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g),m=>m[1]));
      keys.push(...Array.from(fonts).slice(0,32));
    }
    await cache.put(key,response);
  }
  async function work(){
    while(keys.length){
      const key=keys.shift();
      try {await save(key);}
      catch(error){
        const optional=font(key)||key.startsWith('https://fonts.googleapis.com/')||key.includes('/stockfish.js')||key.includes('/@supabase/')||key.includes('/qrious/');
        if(!optional) throw error;
        console.warn('Offline extra unavailable',key);
      }
    }
  }
  const results=await Promise.allSettled(Array.from({length:5},work));
  const failed=results.find(r=>r.status==='rejected');
  if(failed){await caches.delete(name);throw failed.reason;}
}
self.addEventListener('install',event=>event.waitUntil(install()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await self.clients.claim();
  for(const key of await caches.keys()){
    if(key.startsWith(prefix)&&key!==name) await caches.delete(key);
  }
})()));

async function serve(key,request){
  const cache=await caches.open(name).catch(()=>null);
  if(cache){
    const r=await cache.match(key).catch(()=>null);
    if(r){
      const expected=required.get(key)||r.headers.get('X-CM-Hash');
      if(expected && await hash(await r.clone().arrayBuffer()).catch(()=>null)===expected) return r;
    }
  }
  if(font(key)) return fetch(request);
  const fresh=await download(key);
  if(cache) await cache.put(key,fresh.clone()).catch(()=>{});
  return fresh;
}

self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.headers.has('range')) return;
  const u=new URL(req.url);
  if(req.mode==='navigate'){
    if(u.origin+u.pathname!==scope && u.origin+u.pathname!==url('index.html')) return;
    event.respondWith((async()=>{
      // A rollback to a pre-worker deployment must still reach the online page.
      const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),4500);
      try{
        const res=await fetch(req,{cache:'no-store',signal:ctl.signal});
        if(res.ok && res.headers.get('content-type')?.includes('text/html')){
          const text=await res.clone().text();
          if(text.includes('</html>') && text.includes('id="board"')){
            if(!text.includes('src="offline.js"')){
              await self.registration.unregister();
              return res;
            }
            if(await hash(new TextEncoder().encode(text))===required.get(url('index.html'))) return res;
            // Keep one coherent version while the browser stages a new worker.
            self.registration.update().catch(()=>{});
          }
        }
      }catch{} finally{clearTimeout(timer);}
      return serve(url('index.html'),req);
    })());
  }else if(required.has(req.url)||external.has(req.url)||font(req.url)){
    event.respondWith(serve(req.url,req).catch(()=>fetch(req)));
  }
});
