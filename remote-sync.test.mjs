import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const code=await readFile(new URL("./remote-sync.js",import.meta.url),"utf8");
const load = origin=>import("data:text/javascript;base64,"+Buffer.from(code.replace('SYNC_ORIGIN = globalThis.LEMAR_SYNC_ORIGIN || ""',`SYNC_ORIGIN = "${origin}"`)).toString("base64"));
const base="https://demo.invalid", site="https://proteccionvegetal.github.io/control-ambiental/";
const room="R".repeat(22), owner="O".repeat(43), viewer="V".repeat(43);
const makeStore=()=>{const map=new Map();return {getItem:key=>map.get(key)||null,setItem:(key,val)=>map.set(key,val),removeItem:key=>map.delete(key)}};
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test("pairing remains dormant without an approved HTTPS origin and consumes only its fragment",async ()=>{
  const {createRemoteSync,takeInvitation}=await load("");
  assert.equal(takeInvitation(new URL(site+"#curvas"),()=>assert.fail()),null);
  let replaced=null, status;
  globalThis.location={href:site+"#ca-room="+room+"."+viewer};
  globalThis.history={state:null,replaceState:(_,__,url)=>{replaced=url.href;}};
  globalThis.window={localStorage:makeStore(),sessionStorage:makeStore()};
  globalThis.fetch=()=>assert.fail("no backend should be contacted");
  const remote=createRemoteSync({paint:value=>{status=value},enter:()=>assert.fail()});
  assert.equal(replaced,site);
  assert.equal(remote.owner,false);
  assert.equal(status.configured,false);
});

test("PC publishes and phone mirrors with distinct tokens; socket and fallback dedupe",async ()=>{
  const {createRemoteSync}=await load(base);
  const ownerStore=makeStore(),viewStore=makeStore();
  const routeCalls=[], intervals=[], sockets=[];
  const originalInterval=globalThis.setInterval;
  globalThis.setInterval=fn=>{intervals.push(fn);return 1;};
  try {
    let fakeNow=10000;
    globalThis.location={href:site};
    globalThis.window={localStorage:makeStore(),sessionStorage:ownerStore};
    let wire={revision:0,snapshot:null,alerts:[]};
    globalThis.fetch=async (url,options)=>{
      routeCalls.push({url,options});
      const parsed=new URL(url);
      assert.equal(parsed.origin,base);assert.equal(parsed.search,"");
      if(options.method==="POST")return Response.json({room,owner,viewer});
      assert.equal(parsed.pathname,"/v1/rooms/"+room+"/state");
      if(options.method==="PUT"){
        assert.equal(options.headers.Authorization,"Bearer "+owner);
        wire={...JSON.parse(options.body),revision:wire.revision+1};
        return Response.json({revision:wire.revision});
      }
      assert.equal(options.headers.Authorization,"Bearer "+viewer);
      return Response.json(wire);
    };
    globalThis.WebSocket=class extends EventTarget {
      static OPEN=1;
      constructor(url){super();this.url=url;sockets.push(this);}
      send(msg){this.auth=JSON.parse(msg);}
      close(){this.dispatchEvent(new Event("close"));}
    };
    const sample={snapshot:{running:false,speed:5,data:{invernadero:{time:12}}},alerts:[]};
    const pc=createRemoteSync({paint(){},payload:()=>sample,now:()=>fakeNow});
    await pc.activate("a".repeat(40));
    intervals[0]();await flush();
    assert.equal(wire.snapshot.running,false);
    assert.equal(typeof pc.share(),"string");
    assert.equal(new URL(pc.share()).hash,"#ca-room="+room+"."+viewer);
    globalThis.location.href=pc.share();
    globalThis.history={state:null,replaceState(_,__,url){globalThis.location.href=url.href;}};
    globalThis.window={localStorage:makeStore(),sessionStorage:viewStore};
    const received=[];let entered=0,left=0;
    const phone=createRemoteSync({paint(){},enter(){entered++;},leave(){left++;},receive:(packet,notify)=>received.push([packet.revision,notify])});
    await flush();
    const socket=sockets[0];
    assert.equal(socket.url,"wss://demo.invalid/v1/rooms/"+room+"/stream");
    socket.dispatchEvent(new Event("open"));
    assert.deepEqual(socket.auth,{token:viewer});
    assert.equal(entered,1);
    assert.equal(location.href,site);
    sample.snapshot.running=true;
    sample.alerts=[{id:"demo-1",title:"Aviso ficticio"}];
    pc.changed();fakeNow+=1000;intervals[0]();await flush();
    assert.equal(wire.revision,1,"continuous writes respect quiet interval");
    fakeNow+=150;pc.changed(true);await flush();
    socket.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(wire)}));
    socket.dispatchEvent(new MessageEvent("message",{data:JSON.stringify(wire)}));
    assert.deepEqual(received,[[1,false],[2,true]]);
    phone.changed();intervals[1]();await flush();
    assert.equal(routeCalls.filter(r=>r.options.method==="PUT").length,2);
    phone.stop();assert.equal(left,1);
    socket.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({...wire,revision:3})}));
    assert.equal(received.length,2);
  } finally { globalThis.setInterval=originalInterval; }
});
