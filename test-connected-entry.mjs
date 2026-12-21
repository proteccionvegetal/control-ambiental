import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { cwd } from "node:process";
import { extname, resolve, sep } from "node:path";
const root=cwd(), browser=process.argv[2];
let mock=false;
const prefix="/control-ambiental/";
const server=createServer((req,res)=>{
 const path=new URL(req.url,"http://127.0.0.1").pathname;
 if(!path.startsWith(prefix))return res.writeHead(404).end();
 if(path===prefix+"sync-origin.js"){res.writeHead(200,{"Content-Type":"text/javascript"});return res.end("globalThis.LEMAR_SYNC_ORIGIN="+JSON.stringify(mock ? "https://mock-control.invalid" : "")+";");}
 const file=resolve(root,path.slice(prefix.length)||"index.html");
 if(!file.startsWith(root+sep))return res.writeHead(404).end();
 try{if(!statSync(file).isFile())throw 0}
 catch{return res.writeHead(404).end()}
 const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".webmanifest":"application/manifest+json",".png":"image/png"};
 res.writeHead(200,{"Content-Type":types[extname(file)]||"application/octet-stream"});
 createReadStream(file).pipe(res);
});
await once(server.listen(0,"127.0.0.1"),"listening");
const site="http://127.0.0.1:"+server.address().port+prefix;
const app=spawn(browser,["--headless","--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote","--disable-gpu","--disable-background-networking","--disable-component-update","--no-first-run","--remote-debugging-port=0","about:blank"],{stdio:["ignore","ignore","pipe"]});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let ws;
try {
  let bound;
  app.stderr.on("data",chunk=>{const m=/DevTools listening on (ws:\/\/[^\s]+)/.exec(String(chunk));if(m)bound=m[1];});
  for(let i=0;i<100&&!bound;i++)await sleep(40);
  assert.ok(bound,"Chromium exposes a local debugging port");
  const tab=(await (await fetch("http://"+new URL(bound).host+"/json/list")).json())[0];
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws,"open");
  let next=0;const waiting=new Map();
  ws.addEventListener("message",e=>{
    const x=JSON.parse(e.data), handlers=waiting.get(x.id);
    if(handlers){waiting.delete(x.id);x.error?handlers.reject(x.error):handlers.resolve(x.result);}
  });
  const cmd=(method,params={})=>{const id=++next;return new Promise((resolve,reject)=>{waiting.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});};
  const ev=async expression=>{
    const x=await cmd("Runtime.evaluate",{expression,returnByValue:true});
    if(x.exceptionDetails)throw new Error(x.exceptionDetails.exception?.description || "Evaluation exception");
    return x.result.value;
  };
  const until=async expression=>{for(let i=0;i<130;i++){if(await ev(expression))return;await sleep(45);}throw Error(expression+' '+JSON.stringify(await ev('[document.querySelector(\x27#remote-status\x27)?.textContent,sessionStorage.getItem(\x27fixture-requests\x27),navigator.userAgent]')));};
  const navigate=async path=>{const previous=await ev("performance.timeOrigin");await cmd("Page.navigate",{url:site+path});await until(`performance.timeOrigin!==${previous} && document.readyState!=='loading'`);};
  await cmd("Emulation.setDeviceMetricsOverride",{width:393,height:852,deviceScaleFactor:1,mobile:true});
  await navigate("");
  await until("document.querySelector('#lc-intro').open");
  assert.equal(await ev("document.title"),"Tago Sistem");
  assert.equal(await ev("document.activeElement.id"),"lc-enter");
  assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
  await ev("document.querySelector('#lc-enter').click()");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false);
  await until("document.querySelectorAll('.environment').length===3");
  await until("document.querySelectorAll('#lc-circuit-flow .lc-circuit-stage').length===4");
  assert.match(await ev("document.querySelector('#lc-circuit-flow').innerText"),/Calefacción/);
  assert.match(await ev("document.querySelector('#lc-topology-svg').textContent"),/Raspberry Pi/);
  await ev("document.querySelector('#lc-topology-wifi').click();document.querySelector('#lc-topology-sample').click()");
  assert.match(await ev("document.querySelector('#lc-topology-status').textContent"),/1 en cola/);
  assert.match(await ev("document.querySelector('#lc-topology-payload').textContent"),/lemar\/demo\/invernadero\/telemetria/);
  await ev("document.querySelector('#lc-topology-wifi').click()");
  assert.match(await ev("document.querySelector('#lc-topology-status').textContent"),/0 en cola/);
  assert.match(await ev("document.querySelector('#lc-topology-status').textContent"),/1 recibidos/);
  await ev("document.querySelector('#lc-topology-code-open').open=true");
  await until("document.querySelector('#lc-topology-code').textContent.includes('publishSample')");

  assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
  await ev(`(() => {
    const area=document.querySelector("#lc-circuit-area");
    area.value="oficina";area.dispatchEvent(new Event("change"));
    const signal=document.querySelector("#lc-circuit-signal");
    signal.value="consumo";signal.dispatchEvent(new Event("change"));
  })()`);
  assert.match(await ev("document.querySelector('#lc-circuit-flow').innerText"),/Sin mando directo/);
  await ev("document.querySelector('#lc-circuit-tab-report').click()");
  assert.equal(await ev("document.querySelector('#lc-circuit-live').hidden"),true);
  assert.match(await ev("document.querySelector('#lc-circuit-report-body').innerText"),/No es un plano de cableado/);
  assert.ok(await ev("document.querySelectorAll('#lc-circuit-report table').length")>=10);
  await ev("document.querySelector('#lc-circuit-tab-live').click()");

  for(const width of [393,1440]) {
    await cmd("Emulation.setDeviceMetricsOverride",{width,height:852,deviceScaleFactor:1,mobile:width<600});
    assert.equal(await ev("document.documentElement.scrollWidth===document.documentElement.clientWidth"),true);
    assert.equal(await ev("document.querySelector('.setpoint-dial svg').getBoundingClientRect().width>75"),true);
  }
  await cmd("Emulation.setDeviceMetricsOverride",{width:393,height:852,deviceScaleFactor:1,mobile:true});
  const getValue="Number(document.querySelector('.setpoint-range').value)";
  const prior=await ev(getValue);
  const previousArc=await ev("document.querySelector('.setpoint-ring-value').getAttribute('stroke-dasharray')");
  assert.equal(await ev("document.querySelectorAll('.setpoint-dial button').length"),0);
  await ev("document.querySelector('.setpoint-range').focus()");
  await cmd("Input.dispatchKeyEvent",{type:"keyDown",key:"ArrowRight",code:"ArrowRight",windowsVirtualKeyCode:39});
  await cmd("Input.dispatchKeyEvent",{type:"keyUp",key:"ArrowRight",code:"ArrowRight",windowsVirtualKeyCode:39});
  await until(`${getValue}>${prior}`);
  await until(`document.querySelector(".setpoint-ring-value").getAttribute("stroke-dasharray")!==${JSON.stringify(previousArc)}`);
  await ev("document.querySelector('.setpoint-range').focus()");
  await cmd("Input.dispatchKeyEvent",{type:"keyDown",key:"ArrowLeft",code:"ArrowLeft",windowsVirtualKeyCode:37});
  await cmd("Input.dispatchKeyEvent",{type:"keyUp",key:"ArrowLeft",code:"ArrowLeft",windowsVirtualKeyCode:37});
  await until(`${getValue}===${prior}`);
  await until(`document.querySelector(".setpoint-ring-value").getAttribute("stroke-dasharray")===${JSON.stringify(previousArc)}`);
  await ev("document.querySelector('#run').click()");
  await until("document.querySelector('#run').textContent.includes('Reanudar')");
  await navigate("");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"once per tab session");
  await until("document.querySelector('#run').textContent.includes('Reanudar')");
  await ev("sessionStorage.removeItem('lemar:control:intro:v4')");
  await cmd("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await navigate("");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"reduced motion skips automatic intro");
  await ev("document.querySelector('#lc-replay').click()");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),true,"replay works with reduced motion");
  await ev("document.querySelector('#lc-enter').click()");
  await ev("sessionStorage.removeItem('lemar:control:intro:v4')");
  await cmd("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await navigate("?instalar=1");
  await until("document.querySelector('#install-help').open");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"install entry opens only installation dialog");
  await navigate("?panel=curvas");
  await until("document.body.dataset.panel==='curvas'");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"detached panels skip intro");
  await navigate("");
  await until("document.querySelector('#lc-intro').open");
  await until("!document.querySelector('#lc-intro').open");
  const room="R".repeat(22), owner="O".repeat(43), viewer="V".repeat(43), controller="C".repeat(43);
  assert.equal(await ev("document.querySelector('#remote-form').hidden"),true);
  assert.equal(await ev("document.querySelector('#push-toggle').hidden"),true);
  assert.match(await ev("document.querySelector('#remote-status').textContent"),/backend no configurado/);
  mock=true;
  const instrument=String.raw`(()=>{
  Object.defineProperty(navigator,"userAgent",{value:"Mozilla/5.0 (Linux; Android 14) Chrome/138.0.0.0 Mobile Safari/537.36"});
  const saved=()=>JSON.parse(sessionStorage.getItem("fixture-wire")||'{"revision":0,"snapshot":null,"alerts":[]}');
  const requests=()=>JSON.parse(sessionStorage.getItem("fixture-requests")||"[]");
  const log=(kind,value)=>sessionStorage.setItem("fixture-requests",JSON.stringify([...requests(),[kind,value]]));
  const originalFetch=window.fetch.bind(window);
  const origWebSocket=window.WebSocket;
  Object.defineProperty(window,"Notification",{value:{permission:"default",async requestPermission(){log("permission",true);this.permission="granted";return "granted";}}});
  if(!window.PushManager)window.PushManager=class{};
  const worker=navigator.serviceWorker;
  Object.defineProperty(worker,"ready",{value:Promise.resolve({pushManager:{
    getSubscription:async()=>sessionStorage.getItem("fixture-sub")?sub:null,
    subscribe:async ({userVisibleOnly,applicationServerKey})=>{log("subscribe",[userVisibleOnly,applicationServerKey.length]);sessionStorage.setItem("fixture-sub","yes");return sub;}
  }})});
  Object.defineProperty(worker,"getRegistration",{value:async()=>await worker.ready});
  const key=Uint8Array.from({length:65},(_,i)=>i===0?4:1);
  const sub={options:{applicationServerKey:key.buffer},toJSON(){return {endpoint:"https://fcm.googleapis.com/fcm/send/fictitiousabcdefghijklmnop",expirationTime:null,keys:{p256dh:"fixture",auth:"fixture"}}},async unsubscribe(){log("unsubscribe",true);sessionStorage.removeItem("fixture-sub");return true;}};
  window.fetch=async (url,opts={})=>{
    const u=new URL(url,location.href);
    if(u.origin!=="https://mock-control.invalid")return originalFetch(url,opts);
    const method=opts.method||"GET";
    const auth=opts.headers.Authorization;
    log(method,u.pathname);
    if(u.pathname==="/v1/rooms" && method==="POST")return Response.json({room:"R".repeat(22),owner:"O".repeat(43),viewer:"V".repeat(43)});
    if(u.pathname.endsWith("/state")){
      if(method==="GET" && auth==="Bearer "+"V".repeat(43))return window.fixtureExpired?Response.json({error:"unauthorized"},{status:401}):Response.json(saved());
      if(method==="PUT" && auth==="Bearer "+"O".repeat(43)){
        const data={...JSON.parse(opts.body),revision:saved().revision+1};
        sessionStorage.setItem("fixture-wire",JSON.stringify(data));
        return Response.json({revision:data.revision});
      }
    }
    if(u.pathname.endsWith("/controller") && auth==="Bearer "+"O".repeat(43))return Response.json({token:"C".repeat(43)});
    if(u.pathname.endsWith("/commands")){
      if(auth==="Bearer "+"O".repeat(43) && method==="GET")return Response.json({commands:JSON.parse(sessionStorage.getItem("fixture-control-queue")||"[]")});
      if(auth==="Bearer "+"O".repeat(43) && method==="PUT"){sessionStorage.removeItem("fixture-control-queue");return Response.json({ok:true});}
      if(auth==="Bearer "+"C".repeat(43) && method==="POST"){sessionStorage.setItem("fixture-command-request",opts.body);return Response.json({queued:true},{status:202});}
      return Response.json({}, {status:403});
    }
    if(u.pathname.endsWith("/state") && method==="GET" && auth==="Bearer "+"C".repeat(43))return Response.json(saved());
    if(u.pathname.endsWith("/push/status") && auth==="Bearer "+"O".repeat(43))return Response.json({devices:0,last:null});
    if(auth!=="Bearer "+"V".repeat(43))return Response.json({}, {status:403});
    if(u.pathname.endsWith("/key"))return Response.json({publicKey:btoa(String.fromCharCode(...key)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","")});
    if(u.pathname.includes("/devices/"))return Response.json({ok:true});
    return Response.json({}, {status:404});
  };
  class MockSocket extends EventTarget { static OPEN=1;constructor(url){super();if(!url.startsWith("wss://mock-control.invalid/"))return new origWebSocket(url);this.readyState=3;setTimeout(()=>this.dispatchEvent(new Event("close")),10);}close(){} }
  window.WebSocket=MockSocket;window.__mockInitialized=true;
  })();`;
  await cmd("Page.enable");
  await cmd("Page.addScriptToEvaluateOnNewDocument",{source:instrument});
  await cmd("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await navigate("?fixture=1#resumen");
  if(!await ev("!!window.__mockInitialized"))await ev(instrument);
  await until("!document.querySelector('#remote-form').hidden");
  await ev("document.querySelector('#remote-setup').value='a'.repeat(40);document.querySelector('#remote-form').requestSubmit()");
  await until("document.querySelector('#remote-status').textContent.includes('PC vinculada')");
  const minuteBefore=await ev("JSON.parse(sessionStorage.getItem('fixture-wire')).snapshot.data.invernadero.state.time");
  for(const area of ["invernadero","camara","oficina"]){
    const selector="#event-"+area+"-puerta";
    await ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await until(`JSON.parse(sessionStorage.getItem('fixture-wire')).alerts.some(x=>x.code==='door_open'&&x.area===${JSON.stringify(area)})`);
    await until("!document.querySelector('#alert-notice').hidden");
    assert.match(await ev("document.querySelector('#alert-notice-text').textContent"),/Puerta abierta/i);
    await ev("document.querySelector('#alert-notice-dismiss').click()");
    assert.equal(await ev("document.querySelector('#alert-notice').hidden"),true);

    assert.equal(await ev(`JSON.parse(sessionStorage.getItem('fixture-wire')).snapshot.data[${JSON.stringify(area)}].state.time`),minuteBefore);
  }
  const countDoor=(where="")=>ev(`JSON.parse(sessionStorage.getItem('fixture-wire')).alerts.filter(x=>x.code==='door_open'${where}).length`);
  assert.equal(await countDoor(),3);
  await ev("document.querySelector('#event-invernadero-puerta').click()");
  await until("!JSON.parse(sessionStorage.getItem('fixture-wire')).snapshot.data.invernadero.state.activeEvents.includes('puerta')");
  assert.equal(await countDoor(),3,"closing the door is not a warning");
  await ev("document.querySelector('#event-invernadero-puerta').click()");
  await until("JSON.parse(sessionStorage.getItem('fixture-wire')).alerts.filter(x=>x.code==='door_open').length===4");
  assert.equal(await countDoor("&&x.area==='invernadero'"),2,"reopening at the same minute emits a new unique warning");
  await ev("document.querySelector('#advance').click()");
  await until(`JSON.parse(sessionStorage.getItem('fixture-wire')).snapshot.data.invernadero.state.time===${minuteBefore+1}`);
  assert.equal(await countDoor(),4,"timer step doesn't replay the warning");

  assert.equal(await ev("document.querySelector('#push-toggle').hidden"),true,"owner does not enroll");
  await ev("document.querySelector('#remote-copy-control').click()");
  await until("!document.querySelector('#remote-revoke-control').hidden");
  await ev(`sessionStorage.setItem("fixture-control-queue",JSON.stringify([{id:"123e4567-e89b-42d3-a456-426614174000",type:"target",area:"invernadero",key:"temperatura",value:29}]))`);
  await until("Number(document.querySelector('#input-invernadero-temperatura').value)===29");
  await until("JSON.parse(sessionStorage.getItem('fixture-wire')).snapshot.commandAcks.includes('123e4567-e89b-42d3-a456-426614174000')");
  await ev(`sessionStorage.setItem("fixture-control-queue",JSON.stringify([{id:"123e4567-e89b-42d3-a456-426614174001",type:"test_alert",area:"invernadero"}]))`);
  await until("JSON.parse(sessionStorage.getItem('fixture-wire')).alerts.some(x=>x.code==='test_alert')");
  assert.match(await ev("document.querySelector('#alert-notice-text').textContent"),/Alerta de prueba desde el celular/);
  await ev("document.querySelector('#remote-push-check').click()");
  await until("document.querySelector('#remote-push-status').textContent.includes('no tiene celulares')");
  await ev(`localStorage.setItem("lemar:control:push-device:v1",JSON.stringify({id:crypto.randomUUID(),room:"Z".repeat(22)}));sessionStorage.setItem("fixture-sub","yes");`);
  await cmd("Emulation.setDeviceMetricsOverride",{width:393,height:852,deviceScaleFactor:1,mobile:true});
  await navigate("?fixture=2#ca-room="+room+"."+viewer);
  if(!await ev("!!window.__mockInitialized"))await ev(instrument);
  await until("document.querySelector('#remote-status').textContent.includes('solo lectura')");
  assert.equal(await ev("document.querySelector('#run').disabled"),true);
  assert.equal(await ev("document.querySelector('#alerts').innerText.includes('Puerta abierta')"),true);
  assert.equal(await ev("document.querySelector('#remote-room').textContent.includes('RRRRR')"),true);
  assert.equal(await ev("document.querySelector('#event-invernadero-puerta').getAttribute('aria-checked')"),"true");
  assert.equal(await ev("document.querySelector('#event-camara-puerta').getAttribute('aria-checked')"),"true");
  assert.equal(await ev("document.querySelector('#alert-notice').hidden"),true,"opening a viewer does not replay old notices");
  await ev(`(() => {
    const packet=JSON.parse(sessionStorage.getItem("fixture-wire"));
    packet.revision++;
    packet.alerts.push({...packet.alerts.find(a=>a.code==="door_open"),id:"fixture-new-viewer-door"});
    sessionStorage.setItem("fixture-wire",JSON.stringify(packet));
  })()`);
  await until("!document.querySelector('#alert-notice').hidden");
  assert.match(await ev("document.querySelector('#alert-notice-text').textContent"),/Puerta abierta/i);

  assert.equal(await ev("location.hash"),"");
  await until("!document.querySelector('#push-toggle').hidden && !document.querySelector('#push-toggle').disabled");
  assert.equal(await ev("document.querySelector('#push-toggle').getAttribute('aria-checked')"),"false");
  assert.match(await ev("document.querySelector('#push-description').textContent"),/otra prueba/);
  await ev("document.querySelector('#push-toggle').click()");
  await until("document.querySelector('#push-result').textContent.includes('Avisos habilitados')");
  assert.equal(await ev("sessionStorage.getItem('fixture-sub')"),"yes");
  await ev("document.querySelector('#push-toggle').click()");
  await until("document.querySelector('#push-result').textContent.includes('Avisos desactivados')");
  assert.equal(await ev("sessionStorage.getItem('fixture-sub')"),null);
  assert.equal(await ev("JSON.parse(sessionStorage.getItem('fixture-requests')).some(([method,path])=>method==='DELETE'&&path.includes('/push/devices/'))"),true);
  await ev("sessionStorage.removeItem('lemar:ambiental:sync:viewer:v1');sessionStorage.removeItem('lemar:ambiental:sync:owner:v1')");
  await navigate("?fixture=restore");
  await until("document.querySelector('#remote-status').textContent.includes('solo lectura')");
  assert.equal(await ev("document.querySelector('#event-invernadero-puerta').getAttribute('aria-checked')"),"true","Android recalls the linked read-only state after a new launch");
  await ev(`(() => {
    const key="lemar:ambiental:sync:android-viewer:v1";
    const data=JSON.parse(localStorage.getItem(key));
    data.room="Z".repeat(22);
    localStorage.setItem(key,JSON.stringify(data));
    window.dispatchEvent(new StorageEvent("storage",{key,newValue:JSON.stringify(data)}));
  })()`);
  await until("document.querySelector('#remote-room').textContent.includes('ZZZZZ')");
  await until("document.querySelector('#remote-status').textContent.includes('solo lectura')");
  await ev("window.fixtureExpired=true");
  await until("document.querySelector('#remote-status').innerText.includes('venció')");
  assert.equal(await ev("document.querySelector('#push-toggle').disabled"),true);
  assert.equal(await ev("document.querySelector('#run').disabled"),true);
  await navigate("?fixture=controller#ca-control="+room+"."+controller);
  await until("document.querySelector('#remote-status').textContent.includes('Control compartido')");
  assert.equal(await ev("document.querySelector('#input-invernadero-temperatura').disabled"),false);
  assert.equal(await ev("document.querySelector('#advance').disabled"),true);
  await ev("document.querySelector('#event-camara-puerta').click()");
  await until("!!sessionStorage.getItem('fixture-command-request')");
  const requested=await ev("JSON.parse(sessionStorage.getItem('fixture-command-request'))");
  assert.equal(requested.type,"event");
  assert.equal(requested.area,"camara");
  assert.equal(requested.key,"puerta");
  assert.equal(requested.value,false);
  await ev("document.querySelector('#remote-test-control').click()");
  await until("JSON.parse(sessionStorage.getItem('fixture-command-request'))?.type==='test_alert'");
  await ev(`location.hash="ca-room="+${JSON.stringify(room)}+"."+${JSON.stringify(viewer)}`);
  await until("document.querySelector('#remote-status').textContent.includes('solo lectura')");
  assert.equal(await ev("document.querySelector('#remote-test-control').hidden"),true);
  await ev(`location.hash="ca-control="+${JSON.stringify(room)}+"."+${JSON.stringify(controller)}`);
  await until("document.querySelector('#remote-status').textContent.includes('Control compartido')");
  assert.equal(await ev("document.querySelector('#remote-test-control').hidden"),false);
  console.log("PASS: door warnings in 3 areas without clock advance, close/reopen semantics, no repeat on a step, populated viewer alert list, 401 expires room; blank-config local app, old route, branding and intro, owner sync and warning metadata, viewer read-only, Android-like permission+enrollment+unsubscribe via injected Chrome/FCM transport fakes.");
} finally {ws?.close();app.kill("SIGTERM");server.close();}
