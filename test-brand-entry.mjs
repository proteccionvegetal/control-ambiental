import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { cwd } from "node:process";
import { extname, resolve, sep } from "node:path";
const root=cwd(), browser=process.argv[2];
const prefix="/control-ambiental/";
const server=createServer((req,res)=>{
 const path=new URL(req.url,"http://127.0.0.1").pathname;
 if(!path.startsWith(prefix))return res.writeHead(404).end();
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
  const until=async expression=>{for(let i=0;i<65;i++){if(await ev(expression))return;await sleep(45);}throw Error(expression);};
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
  await ev("document.querySelector('#run').click()");
  await until("document.querySelector('#run').textContent.includes('Reanudar')");
  await navigate("");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"once per tab session");
  await until("document.querySelector('#run').textContent.includes('Reanudar')");
  await ev("sessionStorage.removeItem('lemar:control:intro:v4')");
  await cmd("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await navigate("");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"reduced motion skips intro");
  await cmd("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await navigate("?instalar=1");
  await until("document.querySelector('#install-help').open");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"install entry opens only installation dialog");
  await navigate("?panel=curvas");
  await until("document.body.dataset.panel==='curvas'");
  assert.equal(await ev("document.querySelector('#lc-intro').open"),false,"detached panels skip intro");
  await cmd("Page.addScriptToEvaluateOnNewDocument",{source:"Object.defineProperty(navigator,'standalone',{value:true})"});
  await navigate("?intro=1");
  await until("document.querySelector('#lc-intro').open");
  assert.equal(await ev("document.querySelector('#lc-enter').hidden"),true);
  await until("!document.querySelector('#lc-intro').open");
  console.log("PASS: old route, mobile widths, new brand, skip, timeout, reduced motion, Dashboard pause persistence, install and detached entry.");
} finally {ws?.close();app.kill("SIGTERM");server.close();}
