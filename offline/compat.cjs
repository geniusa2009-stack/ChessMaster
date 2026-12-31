const pw=require('playwright'),engine=process.argv[2],mobile=process.argv[3];
const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');

const start='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const storage=process.env.SHOTS;
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'cm-offline-'));
async function run(){
  const s={url:'https://geniusa2009-stack.github.io/ChessMaster/'};
  let c,p;
  const open=async(offline=false)=>{
    c=await pw[engine].launchPersistentContext(profile,{offline,viewport:{width:1440,height:960},...(mobile?pw.devices[mobile]:{}),...(engine==='chromium'?{channel:'chrome'}:{})});
    p=c.pages()[0]||await c.newPage();p.setDefaultTimeout(60000);
    console.log(await p.evaluate(()=>navigator.userAgent),offline);
    p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,100))});
    p.on('pageerror',e=>console.log('page error',e.message));
    await p.goto(s.url,{waitUntil:'domcontentloaded',timeout:90000});
  };
  const logged=async()=>{await p.waitForSelector('#app.show');assert.equal(await p.textContent('#wcName'),'TestPlayer');};
  const view=async name=>{await p.locator('[data-view='+name+']').evaluate(e=>e.click());await p.waitForTimeout(1000);};
  const shot=async name=>{if(storage)await p.screenshot({animations:'disabled',path:path.join(storage,name+'.png')});};
  const drag=async uci=>{
    const from=await p.locator('#board .square-'+uci.slice(0,2)).boundingBox(), to=await p.locator('#board .square-'+uci.slice(2,4)).boundingBox();
    await p.mouse.move(from.x+from.width/2,from.y+from.height/2);await p.mouse.down();
    await p.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:12});await p.mouse.up();await p.waitForTimeout(1400);
  };
  try{
    await open();
    for(const [id,value] of Object.entries({suName:'TestPlayer',suEmail:'fixture@example.org',suPass:'TestUser12!',confirmPassword:'TestUser12!'}))await p.fill('#'+id,value);
    await p.click('#suBtn');await logged();
    await p.evaluate(()=>{localStorage.cm_lang='en';localStorage.cm_theme='midnight';localStorage.chessmaster_history=JSON.stringify([{result:'win',opp:'Legacy',date:'2026-10-01',moves:37}]);});

    console.log('registered',await p.evaluate(()=>document.querySelector('#cmStorage')?.textContent));await p.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:90000});
    console.log('Shell active',await p.evaluate(async()=>{const n=(await caches.keys()).find(k=>k.startsWith('cm-shell-'));return [n,(await (await caches.open(n)).keys()).length]}));
    await p.reload({waitUntil:'domcontentloaded'});await logged();
    await p.click('#btnSettingsDropdown');
    await p.click('#cmPack');
    await p.waitForFunction(()=>window.CMOffline.available(),null,{timeout:100000});await shot('pack-saved');
    await p.click('#drawerClose');
    const data=async()=>p.evaluate(async fen=>{
      const lib=CMCorpus.live,m=await lib.ready(),ref=m.packs[0].v+':0';
      const game=await lib.game(ref),ev=await lib.evaluate(fen,false),op=await lib.openingLibrary();
      const daily=await lib.daily('2026-12-31');
      return [m.puzzles.total,game.id,game.moves.length,ev?.lines[0].move,op.openings.length,daily.id];
    },start);
    const expected=await data();console.log('Real sample',expected);
    assert.ok(expected[2]>0 && expected[3] && expected[4]>0);
    console.log('Stored paths',await p.evaluate(()=>CMCorpus.live.paths()));
    await c.setOffline(true);s.disconnected=true;
    await p.reload({waitUntil:'domcontentloaded'});await logged();
    assert.equal(await p.evaluate(()=>navigator.onLine),false);assert.deepEqual(await data(),expected);console.log('Full offline reload passed');
    await view('play');await shot('offline-board');
    assert.equal(await p.locator('#board img[data-piece]').count(),32);
    assert.ok(await p.evaluate(()=>[...document.querySelectorAll('#board img[data-piece]')].every(x=>x.complete&&x.naturalWidth>0)));
    await p.click('#playBtn');await p.click('#pgStartBtn');
    await p.waitForFunction(()=>document.querySelector('#engineName').textContent==='Stockfish');
    await drag('e2e4');
    await p.waitForFunction(()=>[...document.querySelectorAll('#board [data-piece^=b]')].some(x=>!['7','8'].includes(x.parentElement.dataset.square[1])));
    console.log('Stockfish replied offline');
    await p.reload({waitUntil:'domcontentloaded'});await logged();
    await p.waitForFunction(()=>window.CMOffline.available());
    await p.click('#btnSettingsDropdown');await p.click('#cmPack');await p.waitForTimeout(2100);
    assert.equal(await p.inputValue('#czMode'),'pack');
    const first=await p.evaluate(async()=> (await (await (await caches.open('cm-training-v1')).match(new URL('offline-training-v1',location.href))).json()).puzzles[0]);
    console.log('Solve offline',first.id,first.moves);
    for(let i=1;i<first.moves.length;i+=2)await drag(first.moves[i]);
    await p.waitForFunction(id=>JSON.parse(localStorage.cm_cz_state).history.some(h=>h.id===id&&h.ok),first.id);
    await shot('offline-solved');
    await c.close();await open(true);await logged();await p.waitForFunction(()=>CMOffline.available());
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    assert.deepEqual(await data(),expected);
    assert.ok(await p.evaluate(id=>JSON.parse(localStorage.cm_cz_state).history.some(h=>h.id===id&&h.ok)&&localStorage.cm_theme==='midnight'&&localStorage.chessmaster_history.includes('Legacy'),first.id));
    console.log('Offline restart, identity, theme, history and progress passed');
    await view('puzzles');await p.selectOption('#czMode','classic');await p.waitForTimeout(1200);await shot('offline-classic');
    assert.ok(await p.locator('#board [data-piece]').count()>1);
    assert.ok((await p.evaluate(()=>CMCorpus.live.findGames({limit:2}))).length);
    await p.setViewportSize({width:390,height:844});await p.reload({waitUntil:'domcontentloaded'});await logged();await view('play');await shot('offline-mobile');
    assert.equal(await p.locator('#board [data-piece]').count(),32);
    await c.close();s.disconnected=false;await open();await logged();
    await c.setOffline(true);await c.setOffline(false);await p.waitForFunction(()=>document.querySelector('#cmOfflineNote').hidden);
    await p.evaluate(async()=>{
      const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('cm-shell-')));
      await cache.put(new URL('corpus-client.js',location.href),new Response('corrupt'));
    });
    await p.reload({waitUntil:'domcontentloaded'});await logged();
    assert.deepEqual(await data(),expected);
    console.log('Reconnection and corrupted JS cache recovery passed');
    const marker=await p.evaluate(async()=>await (await fetch('corpus/deployed.json?recheck='+Date.now(),{cache:'no-store'})).json());
    assert.equal(marker.commit,'21523e2e267d80a9090853afe798c7b2fb75e285');
    console.log('Live commit confirmed after reconnect',marker.commit);
  }finally{await c?.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
