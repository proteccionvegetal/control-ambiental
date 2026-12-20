import assert from 'node:assert/strict';
import test from 'node:test';
import worker,{ControlRoom} from './worker.mjs';
const ORIGIN='https://proteccionvegetal.github.io';
const SETUP='q'.repeat(43);
function fixture() {
  const rooms=new Map();
  const env={CONTROL_SETUP_CODE:SETUP,CONTROL_ROOMS:{idFromName:n=>n,get(id){
    if(!rooms.has(id)){
      const values=new Map(), sockets=[];
      const storage={values,get:async k=>values.get(k),put:async(k,v)=>values.set(k,v),
        delete:async k=>values.delete(k),transaction:async fn=>fn(storage),setAlarm:async()=>{},deleteAll:async()=>values.clear()};
      const ctx={storage,getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)};
      rooms.set(id,new ControlRoom(ctx,env));
    }
    return rooms.get(id);
  }}};
  function call(path,{method='GET',token,body,origin=ORIGIN,headers={}}={}){
    const options={method,headers:{...headers,...(origin?{Origin:origin}:{}),
      ...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})}};
    if(body)options.body=typeof body==='string'?body:JSON.stringify(body);
    return worker.fetch(new Request('https://test.local'+path,options),env);
  }
  async function create(){const r=await call('/v1/rooms',{method:'POST',token:SETUP});assert.equal(r.status,201);return r.json();}
  return {call,create,rooms};
}
const path=(r,tail='state')=>'/v1/rooms/'+r.room+'/'+tail;
const body={snapshot:{running:true},alerts:[{id:1,title:'DEMO'}]};
test('bootstrap bearer, exact origin, routing and CORS',async()=>{
  const f=fixture();
  for(const opts of [{method:'POST'},{method:'POST',token:'x'.repeat(43)}])
    assert.equal((await f.call('/v1/rooms',opts)).status,401);
  for(const origin of [null,'https://proteccionvegetal.github.io.evil.example','https://github.io']){
    const r=await f.call('/v1/rooms',{method:'OPTIONS',origin});
    assert.equal(r.status,403);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
  }
  assert.equal((await f.call('/v1/rooms',{method:'OPTIONS'})).status,204);
  assert.equal((await f.call('/init',{method:'POST',token:SETUP})).status,404);
  assert.equal((await f.call('/v1/rooms?token=x',{method:'POST',token:SETUP})).status,404);
});
test('owner can write; viewer reads; wrong token and cross-room access rejected',async()=>{
  const f=fixture(), a=await f.create(), b=await f.create();
  assert.match(a.room,/^[\w-]{22}$/);assert.match(a.owner,/^[\w-]{43}$/);
  assert.notEqual(a.owner,a.viewer);assert.notEqual(a.room,b.room);
  assert.equal((await f.call(path(a))).status,401);
  assert.equal((await f.call(path(a),{token:b.viewer})).status,401);
  assert.equal((await f.call(path(a),{token:a.viewer,method:'PUT',body})).status,403);
  assert.deepEqual(await (await f.call(path(a),{token:a.viewer})).json(),{revision:0,snapshot:null,alerts:[]});
  assert.deepEqual(await (await f.call(path(a),{token:a.owner,method:'PUT',body})).json(),{revision:1});
  assert.deepEqual(await (await f.call(path(a),{token:a.viewer})).json(),{revision:1,...body});
  assert.deepEqual(await (await f.call(path(b),{token:b.viewer})).json(),{revision:0,snapshot:null,alerts:[]});
  assert.equal((await f.call(path(a),{token:a.owner,method:'PUT',body})).status,429);
  const auth=f.rooms.get(a.room).storage.values.get('auth');
  assert.equal(auth.owner.length,32);assert.equal(auth.viewer.length,32);
  assert.doesNotMatch(JSON.stringify(auth),new RegExp(a.owner));
});
test('oversized/invalid requests and sensitive field names are blocked',async()=>{
  const f=fixture(),a=await f.create();
  const put=body=>f.call(path(a),{token:a.owner,method:'PUT',body});
  assert.equal((await put(' '.repeat(131073))).status,413);
  assert.equal((await put('{')).status,400);
  assert.equal((await put({snapshot:{apiToken:'not allowed'},alerts:[]})).status,400);
  assert.equal((await put({snapshot:{},alerts:Array.from({length:121},()=>({}))})).status,400);
  assert.equal((await put({snapshot:{},alerts:['invalid']})).status,400);
});
test('socket auth precedes state; only authenticated sockets receive updates',async()=>{
  const f=fixture(),a=await f.create(),b=await f.create();
  const impl=f.rooms.get(a.room);
  class Socket{
    data={role:'pending',deadline:Date.now()+10000};
    sent=[];closed=[];
    deserializeAttachment(){return this.data;}
    serializeAttachment(x){this.data=x;}
    send(x){this.sent.push(JSON.parse(x));}
    close(x){this.closed.push(x);}
  }
  const unauthorized=new Socket(), viewer=new Socket(), quiet=new Socket();
  for(const s of [unauthorized,viewer,quiet])impl.ctx.acceptWebSocket(s);
  await impl.webSocketMessage(unauthorized,JSON.stringify({token:b.viewer}));
  assert.deepEqual(unauthorized.closed,[1008]);assert.deepEqual(unauthorized.sent,[]);
  await impl.webSocketMessage(viewer,JSON.stringify({token:a.viewer}));
  assert.deepEqual(viewer.sent,[{revision:0,snapshot:null,alerts:[]}]);
  await f.call(path(a),{token:a.owner,method:'PUT',body});
  assert.deepEqual(viewer.sent[1],{revision:1,...body});
  assert.deepEqual(quiet.sent,[]);
  await impl.webSocketMessage(viewer,JSON.stringify(body));
  assert.deepEqual(viewer.closed,[1008]);
  await impl.alarm();
  assert.equal((await f.call(path(a),{token:a.viewer})).status,401);
});

test('one-time setup codes are issued only by the admin, expire, and cannot be replayed',async()=>{
  const f=fixture(), issue=(token,origin=ORIGIN)=>f.call('/v1/pairing-code',{method:'POST',token,origin});
  assert.equal((await issue()).status,401);
  assert.equal((await issue(SETUP,'https://example.invalid')).status,403);
  const first=await issue(SETUP);
  assert.equal(first.status,201);
  assert.equal(first.headers.get('cache-control'),'no-store');
  const {code,expiresIn}=await first.json();
  assert.match(code,/^lc1_[\w-]{32}$/);
  assert.equal(expiresIn,900);
  assert.equal((await issue(code)).status,401);
  const redeem=token=>f.call('/v1/rooms',{method:'POST',token});
  assert.equal((await redeem('lc1_'+'x'.repeat(32))).status,401);
  assert.equal((await redeem(code)).status,201);
  assert.equal((await redeem(code)).status,401);
  const second=await (await issue(SETUP)).json();
  const storage=f.rooms.get('lemar-one-time-pairing').storage;
  const entry=await storage.get('oneTimePairing');
  assert.equal(entry.hash.length,32);
  assert.equal(JSON.stringify(entry).includes(second.code),false);
  await storage.put('oneTimePairing',{...entry,expires:Date.now()-1});
  assert.equal((await redeem(second.code)).status,401);
});

test('only the room owner can see the aggregate push status',async()=>{
  const f=fixture(), first=await f.create(), second=await f.create();
  const status=path(first,'push/status');
  assert.equal((await f.call(status)).status,401);
  assert.equal((await f.call(status,{token:first.viewer})).status,403);
  assert.equal((await f.call(status,{token:second.owner})).status,401);
  assert.equal((await f.call(status,{token:first.owner,method:'POST'})).status,405);
  assert.deepEqual(await (await f.call(status,{token:first.owner})).json(),{devices:0,last:null});
});

test('controller can request fixed actions, viewer cannot, and owner can revoke',async()=>{
  const f=fixture(), room=await f.create();
  const k=path(room,'controller'), commands=path(room,'commands');
  assert.equal((await f.call(k,{token:room.viewer,method:'POST'})).status,403);
  const granted=await f.call(k,{token:room.owner,method:'POST'});
  assert.equal(granted.status,201);
  const {token}=await granted.json();
  const command={id:crypto.randomUUID(),type:'event',area:'invernadero',key:'puerta',value:true};
  const send=(t,body=command)=>f.call(commands,{token:t,method:'POST',body});
  assert.equal((await send(room.viewer)).status,403);
  assert.equal((await send(token,{...command,key:'arbitrary'})).status,400);
  assert.equal((await send(token)).status,202);
  assert.equal((await send(token)).status,202);
  assert.equal((await f.call(path(room),{token,method:'PUT',body})).status,403);
  assert.equal((await f.call(commands,{token})).status,403);
  assert.deepEqual(await (await f.call(commands,{token:room.owner})).json(),{commands:[command]});
  assert.equal((await f.call(commands,{token:room.owner,method:'PUT',body:[command.id]})).status,200);
  assert.deepEqual(await (await f.call(commands,{token:room.owner})).json(),{commands:[]});
  assert.equal((await f.call(k,{token:room.owner,method:'DELETE'})).status,200);
  assert.equal((await send(token)).status,401);
});