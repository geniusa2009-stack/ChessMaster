// The optional pack contains public puzzle records only, never player data.
(() => {
  'use strict';
  const key = new URL('offline-training-v1',location.href).href;
  const button = document.getElementById('cmPack');
  const status = document.getElementById('cmStorage');
  const text = (en,ar,fr) => document.documentElement.lang === 'ar' ? ar : document.documentElement.lang === 'fr' ? fr : en;
  let saved = [], position = 0, pending = false, packFailed = false;
  let shell = 'loading';
  function show() {
    button.disabled = pending || (!navigator.onLine && !saved.length);
    button.querySelector('.di-label').textContent = pending ? text('Saving…','جارٍ الحفظ…','Enregistrement…') :
      saved.length ? text('Train offline · 24 puzzles','تدريب بلا إنترنت · ٢٤ لغزًا','Hors ligne · 24 exercices') :
      text('Save 24 offline puzzles','حفظ ٢٤ لغزًا بلا إنترنت','Enregistrer 24 exercices');
    status.textContent = shell === 'ready' ? text('Available offline on this device','متاح بلا إنترنت على هذا الجهاز','Disponible hors ligne') :
      shell === 'loading' ? text('Preparing offline files…','جارٍ تجهيز الملفات…','Préparation…') :
      text('Offline files unavailable. Check storage and reconnect.','تعذّر حفظ الملفات. تحقّق من المساحة والاتصال.','Vérifiez le stockage et la connexion.');
    if(packFailed) status.textContent=text('Pack not saved. Check storage and connection.','لم تُحفظ الحزمة. تحقق من المساحة والاتصال.','Pack non enregistré. Vérifiez le stockage et la connexion.');
    const note = document.getElementById('cmOfflineNote');
    note.hidden = navigator.onLine;
    note.textContent = navigator.onLine ? '' : text('Offline · Saved content only. Live play, videos and cloud tools need internet.','بلا إنترنت · المحتوى المحفوظ فقط. اللعب المباشر والفيديو والخدمات السحابية تتطلب اتصالاً.','Hors ligne · Contenu enregistré uniquement. Jeu en ligne, vidéos et services distants indisponibles.');
  }
  function option(){
    const select=document.getElementById('czMode');
    if(saved.length && !select.querySelector('[value="pack"]')) select.add(new Option(text('Offline pack','حزمة بلا إنترنت','Pack hors ligne'),'pack'));
  }
  window.CMOffline = {
    label: () => text('Offline · downloaded content only','بلا إنترنت · المحتوى المحفوظ فقط','Hors ligne · contenu enregistré uniquement'),
    next(skip) {
      for(let i=0;i<saved.length;i++){
        const p=saved[position++ % saved.length];
        if(!skip(p.id)) return p;
      }
      return saved.length ? saved[position++ % saved.length] : null;
    },
    available: () => saved.length > 0,
    show
  };
  async function restore(){
    const r=await (await caches.open('cm-training-v1')).match(key);
    if(!r) return;
    const data=await r.json();
    if(data.format!==1 || data.puzzles.length!==24 || !data.puzzles.every(p=>p.fen && p.moves.length>=2 && p.id)) return;
    saved=data.puzzles;option();show();
  }
  button.addEventListener('click',async()=>{
    if(saved.length){
      document.getElementById('drawerClose').click();
      const select=document.getElementById('czMode');
      select.value='pack';select.dispatchEvent(new Event('change'));
      return;
    }
    if(pending || !navigator.onLine)return;
    pending=true;packFailed=false;show();
    try {
      const lib=window.CMCorpus.live, m=await lib.ready();
      const puzzles=[];
      for(const level of [900,1400,1900]){
        const index=m.chunks.findIndex(c=>c[1]>=level && c[2]>=8);
        if(index<0)throw Error('No band');
        const rows=await lib.chunk(index);
        puzzles.push(...rows.slice(0,8));
      }
      if(new Set(puzzles.map(p=>p.id)).size!==24)throw Error('Incomplete pack');
      const body=JSON.stringify({format:1,version:m.version,puzzles});
      if(body.length>128000)throw Error('Pack size');
      await (await caches.open('cm-training-v1')).put(key,new Response(body));
      saved=puzzles;option();
      navigator.storage?.persist?.().catch(()=>{});
    }catch{packFailed=true;}finally{pending=false;show();}
  });
  document.getElementById('btnSettingsDropdown').addEventListener('click',show);
  window.addEventListener('offline',show);
  window.addEventListener('online',()=>{window.CMCorpus?.live?.reconnect();show();register();});
  new MutationObserver(show).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  async function register(){
    try{
      const reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      if(reg.active){shell='ready';show();}
      const check=()=>{
        const sw=reg.installing;
        if(sw)sw.addEventListener('statechange',()=>{
          if(sw.state==='redundant'&&!reg.active){shell='failed';show();}
        });
      };
      check();reg.addEventListener('updatefound',check);
      await navigator.serviceWorker.ready;
      shell='ready';
    }catch{shell=navigator.serviceWorker?.controller?'ready':'failed';}
    show();
  }
  show();restore().catch(()=>{});register();
})();
