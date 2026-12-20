import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import test from "node:test";
const script=await readFile(new URL("./push-sw.js",import.meta.url),"utf8");
const example={v:1,id:"a".repeat(32),area:"invernadero",code:"door_open"};
function install(origin) {
 const fired=[], handlers=new Map();
 const self={
   LEMAR_SYNC_ORIGIN:origin,
   registration:{scope:"https://example.invalid/control-ambiental/",async showNotification(...args){fired.push(args);}},
   addEventListener:(type,fn)=>handlers.set(type,fn),
 };
 runInNewContext(script,{URL,self});
 return {fired,emit:async data=>{let done;handlers.get("push")({data:{text:()=>JSON.stringify(data)},waitUntil:p=>{done=p;}});await done;}};
}
test("blank config never displays a future remote alert", async()=>{
 const sw=install("");
 await sw.emit(example);
 assert.equal(sw.fired.length,0);
});
test("recognized push shows branded title, same dedupe tag and no arbitrary contents",async()=>{
 const sw=install("https://worker.invalid");
 await sw.emit({...example,title:"text not approved"});
 const [title,data]=sw.fired[0];
 assert.equal(title,"Lemar Control · Invernadero");
 assert.equal(data.body,"Puerta abierta simulada.");
 assert.equal(data.tag,"control-ambiental-"+example.id);
 assert.equal(data.renotify,false);
 assert.match(data.icon,/lc-graphite-192\.png$/);
});
