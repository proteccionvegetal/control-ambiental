'use strict';
const CACHE = 'control-ambiental-v9:' + self.registration.scope;
const ASSETS = ['./','./index.html','./control-app.css?v=lc1','./control-app.js?v=lc1','./engine.js','./brand-intro.js','./config.js?v=lc1','./guide.js','./manifest.webmanifest?v=lc1','./documentacion.html','./assets/lemar-control.svg','./assets/lemar-control-192.png','./assets/lemar-control-512.png'];
const URLS = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('control-ambiental-v') && key.endsWith(':' + self.registration.scope) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if(e.request.method!=='GET') return;
  const target=new URL(e.request.url), home=new URL('./',self.registration.scope);
  const panel=['ambientes','invernadero','camara','oficina','curvas','camaras','alertas'];
  if(e.request.mode==='navigate' && target.origin===home.origin &&
     [home.pathname,home.pathname+'index.html'].includes(target.pathname) &&
     (panel.includes(target.searchParams.get('panel'))||target.searchParams.get('instalar')==='1')){
    e.respondWith(fetch(e.request).then(res=>res.ok?res:caches.match(home.href,{cacheName:CACHE}).then(cached=>cached||res)).catch(()=>caches.match(home.href,{cacheName:CACHE})));
    return;
  }
  if (!URLS.has(e.request.url)) return;
  e.respondWith(fetch(e.request).then(response => {
    if (!response.ok) return caches.match(e.request, { cacheName: CACHE }).then(cached => cached || response);
    const result = response.clone();
    caches.open(CACHE).then(cache => cache.put(e.request, result)).catch(() => {});
    return response;
  }).catch(() => caches.match(e.request, { cacheName: CACHE })));
});

self.addEventListener('notificationclick', e=>{
 e.notification.close();
 const target=new URL('./#bandeja',self.registration.scope).href;
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async windows=>{
   for(const c of windows) if(c.url.startsWith(self.registration.scope)&&!new URL(c.url).searchParams.has('panel')){
     await c.navigate(target); return c.focus();
   }
   return self.clients.openWindow(target);
 }));
});
