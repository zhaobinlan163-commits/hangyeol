const NAME='hangyeol-shell-__BUILD__';
const SHELL=['/','/manifest.webmanifest','/icon-192.png','/icon-512.png','/apple-touch-icon.png',/* ASSETS */];
const BOOK='/api/topik/offline-book';
const PUBLIC=[BOOK,'/api/topik/practice-words','/api/topik/grade-words','/api/topik/stats'];

self.addEventListener('install', event=>event.waitUntil((async()=>{
  const cache=await caches.open(NAME);
  await cache.addAll(SHELL.map(url=>new Request(url,{cache:'reload'})));
  await Promise.all(PUBLIC.map(async url=>{
    try{
      const response=await fetch(url,{cache:'reload'});
      if(response.ok && response.headers.get('content-type')?.includes('application/json')) await cache.put(url,response);
    }catch{ /* Keep the installed shell usable if an optional dataset is unavailable. */ }
  }));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key.startsWith('hangyeol-shell-') && key!==NAME) await caches.delete(key);
  }
  await self.clients.claim();
})()));

async function draw(request){
  const copy=request.clone();
  try{return await fetch(request);}catch{
    const body=await copy.json();
    const response=await caches.match(BOOK,{cacheName:NAME});
    if(!response || body.sequential!==true || !Array.isArray(body.excludeWords)) return Response.error();
    const exclude=new Set(body.excludeWords.map(w=>w.trim()));
    const level=body.level;
    const words=(await response.json()).filter(w=>
      (level==='all'||level===w.level||
       level==='TOPIK 3-4级' && [3,4].includes(w.levelNum)||
       level==='TOPIK 5-6级' && [5,6].includes(w.levelNum)) &&
       !exclude.has(w.korean.trim())).slice(0,Math.min(50,body.count));
    return Response.json({words,level,count:words.length});
  }
}

self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(url.origin!==location.origin) return;
  if(req.method==='POST' && url.pathname==='/api/topik/daily-draw'){
    event.respondWith(draw(req));
    return;
  }
  if(req.method!=='GET') return;
  if(req.mode==='navigate' && !url.pathname.startsWith('/api/')){
    event.respondWith(fetch(req).catch(()=>caches.match('/',{cacheName:NAME})));
    return;
  }
  if(!SHELL.includes(url.pathname) && !PUBLIC.includes(url.pathname)) return;
  event.respondWith((async()=>{
    const cache=await caches.open(NAME);
    const cached=await cache.match(url.pathname);
    if(cached) return cached;
    const response=await fetch(req);
    if(response.ok && PUBLIC.includes(url.pathname) && !url.search && response.headers.get('content-type')?.includes('application/json')){
      await cache.put(url.pathname,response.clone());
    }
    return response;
  })());
});
