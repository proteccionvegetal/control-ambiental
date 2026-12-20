
export const SYNC_ORIGIN = globalThis.LEMAR_SYNC_ORIGIN || ""; // Exact approved HTTPS origin, no slash. See SYNC-DEMO.md.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const ROOM = /^[A-Za-z0-9_-]{22}$/;
const OWNER_KEY = "lemar:ambiental:sync:owner:v1";
const VIEWER_KEY = "lemar:ambiental:sync:viewer:v1";
const CHANNEL_KEY = "ca-room";
const verified = value => value && ROOM.test(value.room || "") && TOKEN.test(value.token || "");
function read(store,key) {
  try { const value=JSON.parse(window[store].getItem(key)); return verified(value) ? value : null; }
  catch { return null; }
}
function save(store,key,value) {
  try { value ? window[store].setItem(key,JSON.stringify(value)) : window[store].removeItem(key); }
  catch {}
}
function origin() {
  try {
    const url=new URL(SYNC_ORIGIN);
    return url.protocol==="https:" && url.origin===SYNC_ORIGIN ? url.origin : "";
  } catch { return ""; }
}
// Consume only our fragment, before doing any remote work.
export function takeInvitation(url,replace) {
  const hash=url.hash.slice(1);
  if(!hash.startsWith(CHANNEL_KEY+"=")) return null;
  url.hash="";
  replace(url);
  const [room,token,extra]=hash.slice(CHANNEL_KEY.length+1).split(".");
  return !extra && verified({room,token}) ? {room,token} : null;
}
export function createRemoteSync({paint,enter,leave,receive,payload,now=Date.now}) {
  const base=origin();
  let role="local", auth=null, viewer="", socket=null, revision=-1, generation=0;
  let busy=false, dirty=false, expedited=false, expired=false;
  let retryAt=0, pollAt=0, lastPacket=0, lastWrite=-Infinity, wsFailures=0, wsSeen=false;
  const invitation=takeInvitation(new URL(location.href), url=>history.replaceState(history.state,"",url));
  const update = text => paint({role,text,configured:Boolean(base),canShare:role==="owner"&&!!viewer});
  const endpoint = (suffix="") => base+"/v1/rooms"+suffix;
  const request = async (url,token,init={}) => {
    const headers={Authorization:"Bearer "+token};
    if(init.body) headers["Content-Type"]="application/json";
    const response=await fetch(url,{...init,headers,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(7000)});
    if(!response.ok) throw Object.assign(new Error("request"),{status:response.status});
    return response.json();
  };
  const stateURL=()=>endpoint("/"+auth.room+"/state");
  function result(value) {
    if(!value || !Number.isSafeInteger(value.revision) || value.revision<0) return;
    lastPacket=now();
    if(value.revision>revision && value.snapshot && receive(value,revision>0)!==false) revision=value.revision;
    update(value.snapshot && revision>=0 ? "Viendo la simulación de la PC · solo lectura" : "Vinculado · esperando datos de la PC");
  }
  function markExpired(){
    expired=true;
    if(socket){socket.close();socket=null;}
    update(role==="viewer"?"El enlace venció o no es válido. Pedí a la PC un enlace nuevo.":"La sala venció o no es válida. Salí del vínculo para crear uno nuevo.");
  }
  function stop() {
    generation++;
    if(socket) {socket.close(); socket=null;}
    if(role==="viewer") leave();
    if(role==="viewer") save("sessionStorage",VIEWER_KEY,null);
    if(role==="owner") save("sessionStorage",OWNER_KEY,null);
    role="local"; auth=null; viewer=""; revision=-1; busy=false; dirty=false; expedited=false; expired=false; retryAt=0; pollAt=0; lastPacket=0;lastWrite=-Infinity;wsFailures=0;wsSeen=false;
    update(base?"Demo local · sin vincular":"Solo local · backend no configurado");
  }
  function attachViewer(value) {
    if (!base) return;
    stop();
    role="viewer"; auth=value; save("sessionStorage",VIEWER_KEY,auth); enter();
    update("Conectando al tablero de la PC…");tick();
  }
  function attachOwner(value) {
    role="owner";auth={room:value.room,token:value.token};
    viewer=TOKEN.test(value.viewer || "") ? value.viewer : "";
    save("sessionStorage",OWNER_KEY,{...auth,viewer,origin:base});
    dirty=true;update("Publicando la simulación de esta PC…");tick();
  }
  async function activate(secret) {
    if(!base || role!=="local" || busy || !secret.trim()) return;
    const version=generation;
    busy=true;update("Creando vínculo privado…");
    try {
      const value=await request(endpoint(),secret.trim(),{method:"POST"});
      if(version!==generation) return;
      if(!verified({room:value?.room,token:value?.owner}) || !TOKEN.test(value?.viewer || "")) throw new Error("invalid");
      attachOwner({room:value.room,token:value.owner,viewer:value.viewer});
    } catch {
      if(version===generation) update("No se pudo crear el vínculo. Revisá que el servidor y la clave de activación estén habilitados.");
    } finally { if(version===generation) busy=false; }
  }
  function share() {
    if(role!=="owner" || !viewer) return "";
    const url=new URL(location.href);url.search="";url.hash=CHANNEL_KEY+"="+auth.room+"."+viewer;
    return url.href;
  }
  function connect() {
    if(socket || now()<retryAt || wsFailures>=3) return;
    const version=generation;
    try {
      const ws=new WebSocket(base.replace(/^https:/,"wss:")+"/v1/rooms/"+auth.room+"/stream");
      socket=ws;wsSeen=false;
      ws.addEventListener("open",()=>{if(version===generation)ws.send(JSON.stringify({token:auth.token}));});
      ws.addEventListener("message",event=>{
        if(version!==generation || expired || typeof event.data!=="string")return;
        try { result(JSON.parse(event.data));wsFailures=0;wsSeen=true; } catch {}
      });
      ws.addEventListener("error",()=>ws.close());
      ws.addEventListener("close",()=>{
        if(version!==generation)return;
        socket=null; wsSeen=false; pollAt=0; retryAt=now()+3500;wsFailures++;
      });
    } catch { retryAt=now()+3500;wsFailures++; }
  }
  function tick() {
    if(!base || role==="local" || expired)return;
    const timestamp=now(),version=generation;
    if(role==="viewer") {
      connect();
      const liveSocket=socket?.readyState===WebSocket.OPEN && wsSeen;
      if(!liveSocket && lastPacket && timestamp-lastPacket>9000) update("Sin conexión · mostrando el último estado recibido");
      if(busy || timestamp<pollAt)return;
      pollAt=timestamp+(liveSocket?45000:3200);
      busy=true;
      request(stateURL(),auth.token).then(value=>{if(version===generation)result(value);})
        .catch(error=>{if(version!==generation)return;if(error.status===401)markExpired();else if(!lastPacket || now()-lastPacket>5000)update("Sin conexión · reintentando vínculo");})
        .finally(()=>{if(version===generation)busy=false;});
      return;
    }
    if(!dirty || busy || timestamp<retryAt || timestamp-lastWrite<(expedited?1100:2600))return;
    busy=true;dirty=false;expedited=false;lastWrite=timestamp;
    request(stateURL(),auth.token,{method:"PUT",body:JSON.stringify(payload())})
      .then(value=>{if(version===generation && Number.isSafeInteger(value?.revision))update("PC vinculada · simulación compartida");else throw new Error("invalid");})
      .catch(error=>{if(version!==generation)return;if(error.status===401)markExpired();else {dirty=true;retryAt=now()+2500;update("Sin conexión · los cambios siguen en esta PC");}})
      .finally(()=>{if(version===generation){busy=false;if(dirty)tick();}});
  }
  const owner=read("sessionStorage",OWNER_KEY);
  const priorViewer=read("sessionStorage",VIEWER_KEY);
  if(base && (invitation || priorViewer)) attachViewer(invitation || priorViewer);
  else if(base && owner?.origin===base) attachOwner(owner);
  else update(invitation?"No se pudo usar el enlace: backend no configurado":base?"Demo local · sin vincular":"Solo local · backend no configurado");
  if(base) setInterval(tick,350);
  async function pushRequest(path, options={}){
    if(!base || role!=="viewer" || !auth ||
       !(/^\/(key|devices\/[0-9a-f-]{36})$/.test(path))) throw Error("invalid-push-route");
    const {method="GET",body}=options;
    const prefix="/"+auth.room+"/push";
    if(path==="/key" ? method!=="GET" : !["PUT","DELETE"].includes(method))throw Error("invalid-push-method");
    return request(endpoint(prefix+path),auth.token,{method,...(body?{body:JSON.stringify(body)}:{})});
  }
  async function pushStatus(){
    if(!base || role!=="owner" || !auth || expired)throw Error("not-owner");
    return request(endpoint("/"+auth.room+"/push/status"),auth.token);
  }
  return {activate,stop,share,pushRequest,pushStatus,get room(){return auth?.room || ""},get configured(){return Boolean(base)},get expired(){return expired},changed:(urgent=false)=>{dirty=true;expedited ||= urgent;if(urgent)tick();},get owner(){return role==="owner";}};
}
