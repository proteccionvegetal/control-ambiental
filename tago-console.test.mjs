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
