const KEY="lemar:control:push-device:v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ROOM=/^[A-Za-z0-9_-]{22}$/;
export function androidChrome(agent=navigator.userAgent) {
  return /Android/.test(agent) && /Chrome\//.test(agent) && !/\b(EdgA|OPR|SamsungBrowser|Firefox|GSA|DuckDuckGo)\//.test(agent) && !/; wv\)/.test(agent);
}
function current() {
  try {
    const record=JSON.parse(localStorage.getItem(KEY));
    return record && UUID.test(record.id) && ROOM.test(record.room) ? record : null;
  } catch { return null; }
}
function store(record) {
  try { record ? localStorage.setItem(KEY,JSON.stringify(record)) : localStorage.removeItem(KEY); return true; }
  catch { return false; }
}
function decodeKey(value) {
  if(typeof value!=="string" || !/^[A-Za-z0-9_-]{87}$/.test(value))throw Error("server-key");
  const bytes=Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")+"="),c=>c.charCodeAt(0));
  if(bytes.length!==65 || bytes[0]!==4)throw Error("server-key");
  return bytes;
}
async function withTimeout(promise) {
  let timer;
  try { return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),4500);})]); }
  finally {clearTimeout(timer);}
}
export function wirePush({remote,button,description,warn}) {
  let busy=false, role="local";
  const support=()=>androidChrome() && isSecureContext && "Notification" in window && "PushManager" in window && !!navigator.serviceWorker;
  const forThisRoom=()=>current()?.room===remote()?.room && !!current();
  const supportText="Disponible para Chrome en Android en este piloto.";
  function refresh(nextRole=role) {
    role=nextRole;
    const sync=remote(), record=current();
    button.hidden=!sync?.configured || (!record && role!=="viewer");
    description.hidden=button.hidden;
    button.disabled=busy || (!record && (!support() || sync?.expired));
    button.setAttribute("aria-checked",String(Boolean(record && (role!=="viewer" || forThisRoom()) && !sync?.expired)));
    if(button.hidden)return;
    if(record && role!=="viewer") description.textContent="Este dispositivo ya está inscripto; todavía podés desactivar los avisos.";
    else if(record && !forThisRoom()) description.textContent="Este celular estaba vinculado a otra prueba. Activá el interruptor para recibir avisos de esta PC.";
    else if(record) description.textContent="Inscripción guardada en este celular. El sonido y la vibración los controla Android.";
    else if(sync?.expired) description.textContent="Pedí un enlace vigente para activar los avisos.";
    else description.textContent=support()?"Solo envía avisos de escenarios ficticios de esta sala. Android controla el sonido y la vibración.":supportText;
  }
  async function enable() {
    const sync=remote(), room=sync?.room;
    if(!support() || role!=="viewer" || !room || sync.expired || current())return;
    let created=null;
    const id=crypto.randomUUID();
    try {
      // This must remain the first awaited operation in the click handler.
      const permission=Notification.permission==="default"?await Notification.requestPermission():Notification.permission;
      if(permission!=="granted"){warn("Android no autorizó las notificaciones. Revisá el permiso del sitio en Chrome.");return;}
      const reg=await withTimeout(navigator.serviceWorker.ready);
      const {publicKey}=await sync.pushRequest("/key");
      const applicationServerKey=decodeKey(publicKey);
      const prior=await reg.pushManager.getSubscription();
      const previousKey=prior?.options?.applicationServerKey;
      if(prior && (!previousKey || !new Uint8Array(previousKey).every((byte,i)=>byte===applicationServerKey[i]) || previousKey.byteLength!==65))
        throw Error("different-subscription");
      const sub=prior || (created=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey}));
      if(!store({id,room}))throw Error("local-storage");
      const {ok}=await sync.pushRequest("/devices/"+id,{method:"PUT",body:{subscription:sub.toJSON(),optedIn:true}});
      if(ok!==true)throw Error("subscription");
      warn("Avisos habilitados en este celular. Probá Puerta abierta desde la PC que te dio este enlace.");
    } catch {
      if(current()?.id===id)store(null);
      if(created)await created.unsubscribe().catch(()=>{});
      warn("No se activaron los avisos. Verificá el vínculo, el permiso y que Chrome en Android esté actualizado.");
    }
  }
  async function disable() {
    const record=current(), sync=remote();
    if(!record)return true;
    let locallyDisabled=false, remotelyDisabled=false;
    try {
      const reg=await navigator.serviceWorker.getRegistration("./");
      const sub=await reg?.pushManager?.getSubscription();
      locallyDisabled=!sub || await sub.unsubscribe();
    } catch {}
    if(sync?.room===record.room) {
      try { remotelyDisabled=(await sync.pushRequest("/devices/"+record.id,{method:"DELETE"})).ok===true; }
      catch {}
    }
    if(locallyDisabled || remotelyDisabled) {
      store(null);
      warn(locallyDisabled?"Avisos desactivados en este dispositivo.":"Avisos desactivados para esta sala.");
      return true;
    }
    warn("No pude desactivar los avisos todavía. Probá otra vez o quitá el permiso de notificaciones en Chrome.");
    return false;
  }
  button.addEventListener("click",async()=>{
    if(busy)return;
    busy=true;refresh();
    try {
      if(current() && role==="viewer" && !forThisRoom() && support() && !remote()?.expired){
        if(await disable())await enable();
      } else if(current()) await disable();
      else await enable();
    }
    finally { busy=false;refresh(); }
  });
  return {refresh,disable};
}
