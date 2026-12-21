'use strict';
importScripts('./sync-origin.js?v=door1','./push-sw.js?v=tago1');
const CACHE = 'control-ambiental-v33:' + self.registration.scope;
const ASSETS = ['./tago-mobile.css?v=2','./mobile-manifest.js?v=1','./manifest-mobile.webmanifest?v=1','./tago-periods.js?v=1','./tagofit.css?v=3','./tagofit.js?v=3','./tago-console.css?v=1','./tago-console.js?v=2','./assets/calco-unne.svg','./assets/calco-fca.svg','./assets/calco-proteccion.svg','./console-face.css?v=1','./console-face.js?v=2','./historial.css?v=1','./historial-ui.js?v=4','./historial-model.js?v=1','./','./index.html','./lc-neon-brand.css?v=2','./assets/lc-console-circuit.webp','./control-app.css?v=lc1','./dashboard-matte.css?v=2','./control-app.js?v=tago7','./circuit.css?v=2','./topology-ui.js?v=2','./topology-model.js?v=1','./circuit-ui.js?v=4','./circuit-model.js?v=1','./alert-notice.css?v=1','./setpoint-dial.js?v=1','./setpoint-dial.css?v=2','./engine.js?v=door1','./sync-controls.css?v=1','./switch-controls.css?v=1','./remote-sync.js?v=control2','./push-client.js?v=diag1','./sync-origin.js?v=door1','./push-sw.js?v=tago1','./brand-intro.js?v=tago3','./config.js?v=tago1','./guide.js','./manifest.webmanifest?v=tago1','./documentacion.html','./assets/lc-console-192.png','./assets/lc-console-512.png'];
const URLS = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('control-ambiental-v') && key.endsWith(':' + self.registration.scope) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if(e.request.method!=='GET') return;
  const target=new URL(e.request.url), home=new URL('./',self.registration.scope);
  const panel=['ambientes','invernadero','camara','oficina','curvas','camaras','circuito','alertas'];
  if(e.request.mode==='navigate' && target.origin===home.origin &&
     [home.pathname,home.pathname+'index.html'].includes(target.pathname) &&
     (panel.includes(target.searchParams.get('panel'))||target.searchParams.get('instalar')==='1'||target.searchParams.get('intro')==='1')){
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
