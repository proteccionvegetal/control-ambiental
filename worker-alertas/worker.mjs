import { timingSafeEqual } from 'node:crypto';
import { notifyNewAlert, publicVapidKey, putSubscription, removeSubscription, deliverySummary, recordDelivery, clearControllerSubscriptions } from './push.mjs';
import { cleanAlert, isDeviceId } from './push-policy.mjs';
import { cleanCommand, validId } from './commands.mjs';
const CONTROL_QUEUE = "ca:control:queue:v1";
const CONTROL_TTL = 45_000;
const ID = /^[\w-]{22}$/;
const TOKEN = /^[\w-]{43}$/;
const LIMIT = 128 * 1024;
const ORIGIN = 'https://proteccionvegetal.github.io';
const TTL = 24 * 60 * 60 * 1000;
const ONE_TIME_TTL = 15 * 60 * 1000;
const ONE_TIME_CODE = /^lc1_[\w-]{32}$/;
const empty = () => ({revision:0,snapshot:null,alerts:[]});
const random = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const digest = async s => new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const bearer = req => /^Bearer ([\w-]{32,128})$/.exec(req.headers.get('Authorization') || '')?.[1];
const parsePath = path => /^\/v1\/rooms\/([\w-]{22})\/(state|stream|controller|commands|push\/key|push\/status|push\/devices\/([0-9a-f-]{36}))$/.exec(path);
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function origin(req, env) { return req.headers.get('Origin') === (env.CONTROL_ORIGIN ?? ORIGIN); }
function response(req, payload, status=200) {
  const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  if (req?.headers.has('Origin')) headers['Access-Control-Allow-Origin']=req.headers.get('Origin');
  if (status === 204) return new Response(null,{status,headers:{
    ...headers,'Access-Control-Allow-Methods':'GET, PUT, DELETE, POST, OPTIONS',
    'Access-Control-Allow-Headers':'Authorization, Content-Type'
  }});
  return Response.json(payload,{status,headers});
}
const fail = (req,status,error) => response(req,{error},status);
async function json(req,limit=LIMIT) {
  const size = req.headers.get('Content-Length');
  if (size !== null && (!/^\d+$/.test(size) || +size > limit)) throw 413;
  if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || !req.body) throw 415;
  const reader=req.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true});
  let text='', bytes=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>limit){void reader.cancel().catch(()=>{});throw 413;}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch(e) {throw typeof e === 'number' ? e : 400;}
}
function validData(s) {
  let count=0;
  function safe(x,depth) {
    if(++count>18000 || depth>12) return false;
    if(x===null || typeof x==='boolean')return true;
    if(typeof x==='number')return Number.isFinite(x);
    if(typeof x==='string')return x.length<=2000;
    if(Array.isArray(x))return x.length<=300 && x.every(y=>safe(y,depth+1));
    if(!obj(x))return false;
    const k=Object.keys(x);
    return k.length<=100 && k.every(key=>key.length<=64 && !['__proto__','constructor','prototype'].includes(key) &&
      !/(password|token|secret|credential|camera.?url)/i.test(key) && safe(x[key],depth+1));
  }
  return obj(s) && Object.keys(s).length===2 && obj(s.snapshot) && Array.isArray(s.alerts) &&
    s.alerts.length<=120 && s.alerts.every(obj) && safe(s,0);
}
export default {async fetch(req,env){
  if(!origin(req,env))return fail(null,403,'origin');
  const url=new URL(req.url), path=url.pathname;
  const hit=parsePath(path);
  if(url.search || (!hit && path!=='/v1/rooms' && path!=='/v1/pairing-code')) return fail(req,404,'route');
  if(req.method==='OPTIONS')return response(req,null,204);
  if(path==='/v1/rooms' || path==='/v1/pairing-code'){
    if(req.method!=='POST')return fail(req,405,'method');
    const supplied=bearer(req), expected=env.CONTROL_SETUP_CODE;
    if(!supplied || typeof expected!=='string' || !/^[\w-]{32,128}$/.test(expected))return fail(req,401,'unauthorized');
    const suppliedHash=await digest(supplied);
    const admin=timingSafeEqual(suppliedHash,await digest(expected));
    const pairing=()=>env.CONTROL_ROOMS.get(env.CONTROL_ROOMS.idFromName('lemar-one-time-pairing'));
    const scoped=(op,hash)=>pairing().fetch(new Request('https://internal.local/'+op,{
      method:'POST',body:JSON.stringify([...hash])
    }));
    if(path==='/v1/pairing-code'){
      if(!admin)return fail(req,401,'unauthorized');
      const code='lc1_'+random(24);
      const issued=await scoped('issue-pairing',await digest(code));
      if(!issued.ok)return fail(req,503,'pairing');
      return response(req,{code,expiresIn:ONE_TIME_TTL/1000},201);
    }
    if(!admin){
      if(!ONE_TIME_CODE.test(supplied))return fail(req,401,'unauthorized');
      if(!(await scoped('consume-pairing',suppliedHash)).ok)return fail(req,401,'unauthorized');
    }
    const room=random(16), owner=random(32), viewer=random(32);
    const init=await env.CONTROL_ROOMS.get(env.CONTROL_ROOMS.idFromName(room)).fetch(
      new Request('https://internal.local/init',{method:'POST',body:JSON.stringify({
        owner:[...await digest(owner)],viewer:[...await digest(viewer)]
      })})
    );
    if(!init.ok)return fail(req,503,'room');
    return response(req,{room,owner,viewer},201);
  }
  return env.CONTROL_ROOMS.get(env.CONTROL_ROOMS.idFromName(hit[1])).fetch(req);
}};
export class ControlRoom {
  constructor(ctx,env){this.ctx=ctx;this.storage=ctx.storage;this.env=env;}
  async config() {
    const cfg=await this.storage.get('auth');
    return cfg?.expires>Date.now()?cfg:null;
  }
  async role(token,cfg) {
    if(!cfg || typeof token!=='string' || !TOKEN.test(token))return null;
    const hash=await digest(token);
    const owner=timingSafeEqual(new Uint8Array(cfg.owner),hash);
    const viewer=timingSafeEqual(new Uint8Array(cfg.viewer),hash);
    if(owner)return 'owner';
    if(viewer)return 'viewer';
    return Array.isArray(cfg.controller)&&cfg.controller.length===32 &&
      timingSafeEqual(new Uint8Array(cfg.controller),hash)?'controller':null;
  }
  async fetch(req){
    const url=new URL(req.url);
    if(url.hostname==='internal.local' && req.method==='POST' &&
       ['/issue-pairing','/consume-pairing'].includes(url.pathname)){
      const hash=await req.json();
      if(!Array.isArray(hash) || hash.length!==32 || !hash.every(n=>Number.isInteger(n)&&n>=0&&n<=255))
        return new Response(null,{status:400});
      if(url.pathname==='/issue-pairing'){
        const expires=Date.now()+ONE_TIME_TTL;
        await this.storage.put('oneTimePairing',{hash,expires});
        await this.storage.setAlarm(expires);
        return new Response(null,{status:204});
      }
      const used=await this.storage.transaction(async tx=>{
        const entry=await tx.get('oneTimePairing');
        if(!entry || Date.now()>=entry.expires ||
           !timingSafeEqual(new Uint8Array(entry.hash),new Uint8Array(hash)))return false;
        await tx.delete('oneTimePairing');
        return true;
      });
      return new Response(null,{status:used?204:401});
    }
    if(url.hostname==='internal.local' && url.pathname==='/init' && req.method==='POST'){
      const hashes=await req.json();
      const expires=Date.now()+TTL;
      const initialized=await this.storage.transaction(async tx=>{
        if(await tx.get('auth'))return false;
        await tx.put('auth',{...hashes,expires});
        return true;
      });
      if(!initialized)return new Response(null,{status:409});
      await this.storage.setAlarm(expires);
      return new Response(null,{status:204});
    }
    if(!origin(req,this.env))return fail(null,403,'origin');
    const path=parsePath(url.pathname);
    if(!path || !ID.test(path[1]) || url.search)return fail(req,404,'route');
    const cfg=await this.config();
    if(!cfg)return fail(req,401,'unauthorized');
    if(path[2]==='stream'){
      if(req.method!=='GET' || req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return fail(req,426,'upgrade');
      const sockets = this.ctx.getWebSockets();
      const now=Date.now();
      for(const ws of sockets){
        const data=ws.deserializeAttachment();
        if(data?.role==='pending' && data.deadline<=now)try{ws.close(1008,'authentication timeout');}catch{}
      }
      if(sockets.length>=8 || sockets.filter(ws=>ws.deserializeAttachment()?.role==='pending' && ws.deserializeAttachment()?.deadline>now).length>=3)
        return fail(req,429,'socket_limit');
      const pair=new WebSocketPair(), server=pair[1];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({role:'pending',deadline:now+10000});
      return new Response(null,{status:101,webSocket:pair[0]});
    }
    const role=await this.role(bearer(req),cfg);
    if(!role)return fail(req,401,'unauthorized');
    if(path[2].startsWith('push/')) return this.pushSubscription(req,path,role);
    if(path[2]==='controller')return this.controller(req,role);
    if(path[2]==='commands')return this.commands(req,role,bearer(req));
    if(!['GET','PUT'].includes(req.method))return fail(req,405,'method');
    if(req.method==='GET')return response(req,(await this.storage.get('latest'))?.value ?? empty());
    if(role!=='owner')return fail(req,403,'read_only');
    let input;
    try{input=await json(req);}catch(e){return fail(req,e,e===413?'payload_limit':'invalid_payload');}
    if(!validData(input))return fail(req,400,'invalid_payload');
    const value=await this.storage.transaction(async tx=>{
      const prev=await tx.get('latest');
      const now=Date.now();
      if(prev && now-prev.updated<750)return null;
      const next={revision:(prev?.value.revision??0)+1,...input};
      await tx.put('latest',{value:next,updated:now});
      const previousIds=new Set((prev?.value.alerts??[]).map(x=>x.id));
      // Send only newly committed warning events with recognized synthetic codes.
      // Submissions list outbound alerts oldest to newest; at most one event per accepted request.
      const fresh=x=>x.level==='warning' && x.profile===x.area &&
        !previousIds.has(x.id) && cleanAlert(x);
      // A manual door test must not be hidden by a threshold alert from the same snapshot.
      const alert=input.alerts.findLast(x=>x.code==='test_alert' && fresh(x)) ??
        input.alerts.findLast(x=>x.code==='door_open' && fresh(x)) ?? input.alerts.findLast(fresh);
      return { value:next, alert };
    });
    if(!value)return fail(req,429,'write_limit');
    if(value.alert && publicVapidKey(this.env)) {
      const at=Date.now();
      this.ctx.waitUntil(notifyNewAlert(this.storage,this.env,value.alert,undefined,at)
        .then(outcome=>recordDelivery(this.storage,outcome,at)).catch(()=>{}));
    }
    const data=JSON.stringify(value.value);
    for(const ws of this.ctx.getWebSockets()){
      if(ws.deserializeAttachment()?.role==='paired')try{ws.send(data);}catch{}
    }
    return response(req,{revision:value.value.revision});
  }
  async controller(req,role){
    if(role!=='owner')return fail(req,403,'owner_only');
    if(!['POST','DELETE'].includes(req.method))return fail(req,405,'method');
    const token=req.method==='POST'?random(32):null;
    const hash=token?[...await digest(token)]:null;
    const saved=await this.storage.transaction(async tx=>{
      const current=await tx.get('auth');
      if(!current || current.expires<=Date.now())return false;
      if(hash)current.controller=hash; else delete current.controller;
      await tx.put('auth',current);
      await tx.put(CONTROL_QUEUE,[]);
      return true;
    });
    if(!saved)return fail(req,401,'unauthorized');
    await clearControllerSubscriptions(this.storage);
    for(const ws of this.ctx.getWebSockets()){
      if(ws.deserializeAttachment()?.kind==='controller')try{ws.close(1008,'control link replaced');}catch{}
    }
    if(!token)return response(req,{ok:true});
    return response(req,{token},201);
  }
  async commands(req,role,token){
    if(req.method==='POST'){
      if(role!=='controller')return fail(req,403,'controller_only');
      let raw;try{raw=await json(req,512);}catch(e){return fail(req,e,'invalid_command');}
      const cmd=cleanCommand(raw);
      if(!cmd)return fail(req,400,'invalid_command');
      const hash=await digest(token);
      const outcome=await this.storage.transaction(async tx=>{
        const current=await tx.get('auth'), now=Date.now();
        if(!current?.controller||current.expires<=now||!timingSafeEqual(new Uint8Array(current.controller),hash))return 'revoked';
        const queue=(await tx.get(CONTROL_QUEUE)??[]).filter(x=>x.at+CONTROL_TTL>now);
        if(queue.some(x=>x.cmd.id===cmd.id))return 'queued';
        if(queue.filter(x=>x.at+1000>now).length>=5||queue.length>=32)return 'limited';
        await tx.put(CONTROL_QUEUE,[...queue,{cmd,at:now}]);
        return 'queued';
      });
      if(outcome==='revoked')return fail(req,401,'unauthorized');
      if(outcome==='limited')return fail(req,429,'command_limit');
      return response(req,{queued:true},202);
    }
    if(role!=='owner')return fail(req,403,'owner_only');
    if(req.method==='GET'){
      const now=Date.now();
      const queue=(await this.storage.get(CONTROL_QUEUE)??[]).filter(x=>x.at+CONTROL_TTL>now);
      return response(req,{commands:queue.map(x=>x.cmd)});
    }
    if(req.method!=='PUT')return fail(req,405,'method');
    let ids;try{ids=await json(req,1536);}catch(e){return fail(req,e,'invalid_ack');}
    if(!Array.isArray(ids)||ids.length>32||!ids.every(validId))return fail(req,400,'invalid_ack');
    const seen=new Set(ids);
    await this.storage.transaction(async tx=>{
      const now=Date.now();
      await tx.put(CONTROL_QUEUE,(await tx.get(CONTROL_QUEUE)??[]).filter(x=>x.at+CONTROL_TTL>now&&!seen.has(x.cmd.id)));
    });
    return response(req,{ok:true});
  }
  async pushSubscription(req,path,role){
    if(path[2]==='push/status'){
      if(role!=='owner')return fail(req,403,'owner_only');
      if(req.method!=='GET')return fail(req,405,'method');
      return response(req,await deliverySummary(this.storage));
    }
    if(!['viewer','controller'].includes(role))return fail(req,403,'viewer_only');
    if(path[2]==='push/key'){
      if(req.method!=='GET')return fail(req,405,'method');
      const publicKey=publicVapidKey(this.env);
      return publicKey ? response(req,{publicKey}) : fail(req,503,'push_unavailable');
    }
    const deviceId=path[3];
    if(!isDeviceId(deviceId))return fail(req,400,'invalid_device');
    if(req.method==='DELETE'){
      await removeSubscription(this.storage,deviceId);
      return response(req,{ok:true});
    }
    if(req.method!=='PUT')return fail(req,405,'method');
    if(!publicVapidKey(this.env))return fail(req,503,'push_unavailable');
    let x;
    try{x=await json(req,3*1024);}catch(e){return fail(req,e,e===413?'payload_limit':'invalid_payload');}
    if(!obj(x) || Object.keys(x).length!==2 || x.optedIn!==true || !obj(x.subscription))
      return fail(req,400,'invalid_subscription');
    const result=await putSubscription(this.storage,deviceId,x.subscription,x.optedIn,Date.now(),role);
    if(result==='limit')return fail(req,429,'device_limit');
    if(result!=='saved')return fail(req,400,'invalid_subscription');
    return response(req,{ok:true});
  }
  async webSocketMessage(ws,message){
    const a=ws.deserializeAttachment();
    if(a?.role!=='pending' || a.deadline<Date.now() || typeof message!=='string' || message.length>128){
      ws.close(1008,'authentication required');return;
    }
    let m;
    try{m=JSON.parse(message);}catch{}
    const role=obj(m) && Object.keys(m).length===1 && await this.role(m.token,await this.config());
    if(role!=='viewer' && role!=='owner' && role!=='controller'){ws.close(1008,'authentication required');return;}
    const current=(await this.storage.get('latest'))?.value??empty();
    ws.serializeAttachment(role==='controller'?{role:'paired',kind:role}:{role:'paired'});
    ws.send(JSON.stringify(current));
  }
  webSocketClose(ws,code){try{ws.close(code===1006?1000:code);}catch{}}
  webSocketError(ws){try{ws.close(1011,'socket error');}catch{}}
  async alarm(){
    const pairing=await this.storage.get('oneTimePairing');
    if(pairing?.expires>Date.now()){await this.storage.setAlarm(pairing.expires);return;}
    for(const ws of this.ctx.getWebSockets())try{ws.close(1008,'room expired');}catch{}
    await this.storage.deleteAll();
  }
}

