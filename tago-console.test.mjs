import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test} from "node:test";
const read = path => readFileSync(new URL(path, import.meta.url),"utf8");
test("the app update preserves the public install identity and synchronization scope",()=>{
  const manifest=JSON.parse(read("./manifest.webmanifest"));
  assert.equal(manifest.name,"Tago Sistem");
  for(const key of ["id","scope","start_url"]) assert.equal(manifest[key],"./");
  const app=read("./control-app.js");
  assert.match(app,/if \(!panelWindow\) \{initCompactConsole\(\)/);
  assert.match(app,/lemar:ambiental:panel-unificado:v1/);
  assert.match(read("./sw.js"),/\#bandeja/);
});
test("all institutional marks, navigation styles and script are cached for the installed app",()=>{
  const index=read("./index.html"), sw=read("./sw.js");
  for(const file of ["assets/calco-unne.svg","assets/calco-fca.svg","assets/calco-proteccion.svg","tago-console.css?v=1"]){
    assert.ok(index.includes(file),file);assert.ok(sw.includes(file),file);
  }
  assert.match(sw,/tago-console\.js\?v=2/);
});

test("Android usa pantalla completa instalada sin cambiar la identidad web",()=>{
 const pc=JSON.parse(read("./manifest.webmanifest")), phone=JSON.parse(read("./manifest-mobile.webmanifest"));
 assert.equal(pc.display,"standalone");assert.equal(phone.display,"fullscreen");
 for(const key of ["id","scope","start_url"]) assert.equal(phone[key],pc[key]);
 assert.match(read("./index.html"),/Entrar en navegador/);
 assert.doesNotMatch(read("./index.html"),/Omitir intro/);
 assert.match(read("./sw.js"),/manifest-mobile\.webmanifest\?v=1/);
});

test("Circuito ofrece cuatro vistas y conserva Red, Registro y exportaciones",()=>{
 const html=read("./index.html"), sw=read("./sw.js");
 for(const id of ["lc-circuit-live","lc-circuit-control","lc-circuit-record","lc-circuit-report","lc-circuit-print","lc-circuit-download"]){
   assert.ok(html.includes('id="'+id+'"'),id);
 }
 assert.match(sw,/topology-ui\.js\?v=2/);
 assert.match(sw,/circuit-ui\.js\?v=4/);
 assert.match(read("./brand-intro.js"),/requestFullscreen/);
});
