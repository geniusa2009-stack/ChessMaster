// Static release preview, scoped like GitHub Pages. Only explicit public shards
// are proxied. No account, header, cookie or query data is forwarded.
const fs=require('node:fs'), http=require('node:http'), path=require('node:path');
const {execFileSync}=require('node:child_process');
const mime={'html':'text/html; charset=utf-8','js':'text/javascript','png':'image/png'};
module.exports=async function preview(dir){
  execFileSync('python3',['offline/build.py',dir]);
  const state={broken:false,changes:'',hits:0};
  const service=http.createServer(async(req,res)=>{
    try{
      if(state.disconnected){res.writeHead(503).end();return;}
      if(req.url==='/observer'){res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Activation observer</title>');return;}
      let name=new URL(req.url,'http://localhost').pathname.replace(/^\/ChessMaster\//,'')||'index.html';
      if(/^corpus\/(?:[\w-]+\/)*[\w-]+\.(bin|json)$/.test(name)){
        state.hits++;
        for(let attempt=1;attempt<=3;attempt++)try{
          const u=await fetch('https://geniusa2009-stack.github.io/ChessMaster/'+name,{redirect:'error',signal:AbortSignal.timeout(18000)});
          if(!u.ok)throw Error('HTTP '+u.status);
          const body=Buffer.from(await u.arrayBuffer());res.writeHead(200);res.end(body);return;
        }catch(e){if(attempt===3)throw e;}
      }
      if(!['index.html','offline.js','sw.js','corpus-client.js','og-image.png'].includes(name)){res.writeHead(404).end();return}
      let body=state.baseline?.[name] || fs.readFileSync(path.join(dir,name));
      if(name==='sw.js'&&state.changes)body=body.toString().replace(/const VERSION="\w+"/,'const VERSION="'+state.changes+'"');
      if(name==='offline.js'&&state.broken){state.injected=true;state.changes="";body=Buffer.from('truncated');}
      res.writeHead(200,{'Content-Type':mime[name.split('.').pop()],'Cache-Control':'no-store'});res.end(body);
    }catch(e){console.error(req.url,e.message);res.writeHead(502).end()}
  });
  await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
  state.url='http://127.0.0.1:'+service.address().port+'/ChessMaster/';
  state.close=()=>{service.close();service.closeAllConnections()};
  return state;
};
