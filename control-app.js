import { initCompactConsole } from "./tago-console.js?v=2";
import {consoleScale,makeReadingDial,simulationClock,clockFraction} from './console-face.js?v=2';
import { initHistory } from './historial-ui.js?v=4';
import { DIAL_START, DIAL_SWEEP, dialValue } from "./setpoint-dial.js?v=1";
import { PROFILES, createState, step, setSetpoint, setMode, toggleEvent } from "./engine.js?v=door1";
import { initCircuit } from "./circuit-ui.js?v=3";
import { initTopology } from "./topology-ui.js?v=1";
import { createRemoteSync } from "./remote-sync.js?v=control2";
import { wirePush,androidChrome } from "./push-client.js?v=diag1";
let circuitView=null,topologyView=null,historyView=null;
let remoteSync=null, parking=null, remoteInbox=[], remoteSeen=new Set(), remoteKnown=new Set();
let commandAcks=[];
const isBlocked=()=>isViewer()&&!remoteSync?.canControl;
const controlInput=(command,action)=>isViewer()?remoteSync?.sendCommand(command):transact(action);
const outbound=new Map();
const isViewer=()=>!!parking;
const config = window.AMBIENTE_CONFIG || {};
const $ = id => document.getElementById(id);
const hasProfile = id => Object.prototype.hasOwnProperty.call(PROFILES, id);
if (config.profile != null && !hasProfile(config.profile)) {
  $("zone-description").textContent = "No se pudo cargar: revisá la configuración del ambiente.";
  throw new Error("Identificador de ambiente no reconocido");
}
const ids = config.profile == null ? Object.keys(PROFILES) : [config.profile];
const hub = ids.length > 1;
const title = config.title || "Tago Sistem";
const journalKey = "lemar:ambiental:alertas-demo:v1";
const journalLimit = 120;
const localJournal = [];
const labels = { invernadero: "Invernadero 1", camara: "Cámara controlada", oficina: "Oficina" };
const fmt = (n, d = 0) => new Intl.NumberFormat("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const CLOCK_START = 8 * 60;
const shortClock = minute => String(Math.floor((minute + CLOCK_START) / 60) % 24).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
const clock = minute => "Día " + (Math.floor((minute + CLOCK_START) / 1440) + 1) + " · " + shortClock(minute);
function el(tag, str, cls) {
  const element = document.createElement(tag);
  if (str !== undefined) element.textContent = str;
  if (cls) element.className = cls;
  return element;
}
function session(id) {
  const state = createState(id);
  return { state, history: [{ time: state.time, values: state.values }], delivered: new Set(), origin: (globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2)), seq: 0 };
}
const sessions = Object.fromEntries(ids.map(id => [id, session(id)]));
let running = true, speed = 1, lastTickMs=Date.now();
const stateKey = "lemar:ambiental:panel-unificado:v1";
const windowTitles=Object.freeze({
  ambientes:"Ambientes", invernadero:"Invernadero 1", camara:"Cámara controlada",
  oficina:"Oficina", curvas:"Curvas", camaras:"Cámaras", circuito:"Circuito", alertas:"Alertas"
});
const windowSections=Object.freeze({
  ambientes:"ambientes",invernadero:"ambiente-invernadero",camara:"ambiente-camara",
  oficina:"ambiente-oficina",curvas:"curvas",camaras:"camaras",circuito:"circuito",alertas:"bandeja"
});
const requestedPanel=new URL(location.href).searchParams.get("panel");
const panelWindow=Object.hasOwn(windowTitles,requestedPanel) ? requestedPanel : null;
const detached=new Map(), windowButtons=new Map();
function statusWindow(text){ $("window-status").textContent=text; }
function panelLabel(key){return detached.has(key)?"Reintegrar "+windowTitles[key]:"Separar "+windowTitles[key];}
function setDetached(key,child) {
  if(child) detached.set(key,child); else detached.delete(key);
  $(windowSections[key]).classList.toggle("is-detached",Boolean(child));
  windowButtons.get(key).textContent=panelLabel(key);
  windowButtons.get(key).setAttribute("aria-pressed",String(Boolean(child)));
}
function initWindows(){
  if(panelWindow) {
    document.body.dataset.panel=panelWindow;
    $("window-header").hidden=false; $("window-title").textContent=windowTitles[panelWindow];
    document.title=windowTitles[panelWindow]+" · Tago Sistem";
    $("window-close").hidden=!window.opener;
    $("window-close").addEventListener("click",()=>window.close());
    $("window-back").addEventListener("click",e=>{
      if(!window.opener||window.opener.closed)return;
      e.preventDefault();window.opener.focus();window.close();
    });
    return;
  }
  for(const key of Object.keys(windowTitles)) {
    const button=el("button",panelLabel(key));button.type="button";button.id="separar-"+key;
    button.setAttribute("aria-pressed","false");
    button.disabled=!sharedLocally;
    windowButtons.set(key,button);$("window-buttons").append(button);
    button.addEventListener("click",()=>{
      if(detached.has(key)){
        const child=detached.get(key); if(!child.closed) child.close();
        setDetached(key,null);statusWindow(windowTitles[key]+" volvió al tablero.");
        return;
      }
      const individual=["invernadero","camara","oficina"];
      if ((key==="ambientes"&&individual.some(id=>detached.has(id)))||(individual.includes(key)&&detached.has("ambientes"))){
        statusWindow("Reintegrá el panel de Ambientes o sus ventanas individuales antes de cambiar de modo.");return;
      }
      const url=new URL("./",location.href);url.searchParams.set("panel",key);
      const child=window.open(url.href,"control_ambiental_panel_"+key,"popup,width=1060,height=790,resizable,scrollbars");
      if(!child){statusWindow("El navegador bloqueó la ventana. Permití las ventanas emergentes de esta página y probá otra vez.");return;}
      setDetached(key,child);child.focus();
      statusWindow(windowTitles[key]+" está en una ventana separada.");
    });
  }
  if(!sharedLocally) statusWindow("No se pueden separar los paneles: este navegador no permite sincronizar sus ventanas.");
  document.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener("click",e=>{
    const key=Object.keys(windowSections).find(k=>"#"+windowSections[k]===link.getAttribute("href"));
    const child=detached.get(key);
    if(child&&!child.closed){e.preventDefault();child.focus();}
  }));
  setInterval(()=>{
    for(const [key,child] of detached) if(child.closed){setDetached(key,null);statusWindow(windowTitles[key]+" volvió al tablero.");}
  },400);
}
const panels = new Map();
const sharedLocally=Boolean(navigator.locks && (()=>{try {localStorage.setItem(stateKey+":test","1");localStorage.removeItem(stateKey+":test");return true;}catch{return false;}})());
function transact(action) {
  if (isViewer()) return;
  if (!sharedLocally) return action();
  return navigator.locks.request(stateKey,()=>{
    if (isViewer()) return;
    restore();
    return action();
  }).catch(()=>feedback("No se pudo sincronizar el cambio. Probá de nuevo."));
}

function persist(urgent=false) {
  try {
    if (isViewer()) return;
    remoteSync?.changed(urgent);
    localStorage.setItem(stateKey, JSON.stringify({...simulationSnapshot(),lastTickMs}));
  } catch { /* simulation is still usable with blocked storage */ }
}
function simulationSnapshot() {
  const data=Object.fromEntries(ids.map(id=>{
    const {state,history}=sessions[id];
    const {time,values,setpoints,mode,activeEvents,actuators,conditions,doorOpenCount}=state;
    return [id,{state:{time,values,setpoints,mode,activeEvents,actuators,conditions,doorOpenCount},history}];
  }));
  return {running,speed,data,commandAcks};
}
function restore() {
  try { applySnapshot(JSON.parse(localStorage.getItem(stateKey) || "null")); }
  catch { /* ignore unavailable local storage */ }
}
function applySnapshot(saved) {
  try {
    if (!saved || !saved.data) return;
    if (typeof saved.running === "boolean") running=saved.running;
    if(Array.isArray(saved.commandAcks))commandAcks=saved.commandAcks.filter(x=>typeof x==="string"&&/^[0-9a-f-]{36}$/.test(x)).slice(-32);
    if ([1,5,20].includes(saved.speed)) speed=saved.speed;
    if (Number.isFinite(saved.lastTickMs) && saved.lastTickMs>0) lastTickMs=Math.min(saved.lastTickMs,Date.now());
    for (const id of ids) {
      const rec=saved.data[id], p=PROFILES[id], original=sessions[id].state;
      if (!rec?.state || !Array.isArray(rec.history)) continue;
      const a=rec.state;
      const timeOK=t=>Number.isSafeInteger(t) && t>=0 && t<1000000000;
      const validValues=v=>v && p.metrics.every(m=>Number.isFinite(v[m.id]) && v[m.id]>=m.min && v[m.id]<=m.max);
      if (!timeOK(a.time) || !validValues(a.values)) continue;
      let next={...original,time:a.time,doorOpenCount:Number.isSafeInteger(a.doorOpenCount)&&a.doorOpenCount>=0 ? a.doorOpenCount : 0};
      next.values=Object.fromEntries(p.metrics.map(m=>[m.id,a.values[m.id]]));
      for(const c of p.controls) next=setSetpoint(next,c.id,a.setpoints?.[c.id]);
      next=setMode(next,a.mode);
      next.activeEvents=p.events.filter(e=>Array.isArray(a.activeEvents)&&a.activeEvents.includes(e.id)).map(e=>e.id);
      for(const k of p.actuators) next.actuators[k.id]=a.actuators?.[k.id]===true;
      // Keep engine-owned alert conditions; never restore previously delivered alert entries.
      if (a.conditions && typeof a.conditions==="object") next.conditions=Object.fromEntries(Object.entries(a.conditions).slice(0,24).filter(([k,v])=>/^[a-zA-Z0-9_:-]+$/.test(k)&&typeof v==="boolean"));
      const points=rec.history.slice(-91).filter(x=>x && timeOK(x.time) && x.time<=a.time && validValues(x.values));
      const ordered=[...new Map(points.map(x=>[x.time,x])).values()].sort((a,b)=>a.time-b.time);
      if (ordered.at(-1)?.time===a.time) ordered.pop();
      sessions[id].state=next;
      sessions[id].history=[...ordered,{time:next.time,values:next.values}].slice(-91);
    }
  } catch { /* ignore invalid or unavailable local storage */ }
}
restore();
let displayedAlerts = [], chartNeedsFrame = false;
function readJournal() {
  try {
    const data = JSON.parse(localStorage.getItem(journalKey) || "[]");
    return Array.isArray(data) ? data.filter(x => x && hasProfile(x.profile) && typeof x.id === "string" && typeof x.title === "string" && typeof x.description === "string" && Number.isInteger(x.time) && x.time >= 0).slice(-journalLimit) : [];
  } catch { return []; }
}
function journal() {
  const merged = new Map(localJournal.map(x => [x.id, x]));
  for (const item of readJournal()) merged.set(item.id, item);
  return [...merged.values()].slice(-journalLimit);
}
function storeJournal(items) {
  const next = items.slice(-journalLimit);
  localJournal.splice(0, localJournal.length, ...next);
  try { localStorage.setItem(journalKey, JSON.stringify(next)); } catch { /* private mode/storage quota: this tab only */ }
}
function acceptAlerts(id) {
  const s = sessions[id];
  const entries = [];
  for (const alert of [...(s.state.alerts || [])].reverse()) {
    const key = [alert.time, alert.level, alert.title, alert.description, alert.doorOpenCount].join("\u241e");
    if (s.delivered.has(key)) continue;
    s.delivered.add(key);
    entries.push({ id: s.origin + "-" + ++s.seq, profile: id,
      ...(alert.code ? {area:id,code:alert.code} : {}),
      time: Number.isInteger(alert.time) ? alert.time : s.state.time, 
      level: String(alert.level || "info").slice(0,24), title: String(alert.title || "").slice(0,150),
      description: String(alert.description || "").slice(0,400), seen: false });
  }
  if (s.delivered.size > 2000) s.delivered = new Set([...s.delivered].slice(-1000));
  return entries;
}
const alertsPrefKey="lemar:ambiental:avisos-dispositivo:v1";
let alertAudio;
let alertsEnabled=false;
try { alertsEnabled=localStorage.getItem(alertsPrefKey)==="on"; } catch {}
const notified=new Set();
let deliveryKnown=new Set();
function paintAlertsPreference(message){
  $("device-alerts").setAttribute("aria-checked",String(alertsEnabled));
  $("device-test").disabled=!alertsEnabled;
  if(message) $("device-note").textContent=message;
}
function unlockAudio(){
  const Context=window.AudioContext||window.webkitAudioContext;
  if(!Context) return;
  try{ alertAudio ||= new Context();alertAudio.resume().catch(()=>{}); }catch{}
}
function notifyDevice(item, test=false){
  if(!alertsEnabled || (!test && notified.has(item.id))) return;
  notified.add(item.id);
  if(notified.size>300) notified.delete(notified.values().next().value);
  if(document.visibilityState==="visible" && (test || document.hasFocus())){
    try { navigator.vibrate?.([140,90,180]); } catch {}
    if(alertAudio?.state==="running") {
      const now=alertAudio.currentTime, tone=alertAudio.createOscillator(), volume=alertAudio.createGain();
      tone.type="sine"; tone.frequency.setValueAtTime(740,now); tone.frequency.setValueAtTime(550,now+.13);
      volume.gain.setValueAtTime(.001,now);volume.gain.exponentialRampToValueAtTime(.08,now+.025);
      volume.gain.exponentialRampToValueAtTime(.001,now+.32);
      tone.connect(volume);volume.connect(alertAudio.destination);tone.start(now);tone.stop(now+.33);
    }
  }
  if("Notification" in window && Notification.permission==="granted" && navigator.serviceWorker){
    navigator.serviceWorker.ready.then(reg=>reg.showNotification(
      test?"Tago Sistem · prueba":"Tago Sistem · "+labels[item.profile],
      {body:item.title,tag:"control-ambiental-"+item.id,icon:"./assets/lc-console-192.png",vibrate:[140,90,180]}
    )).catch(()=>{});
  }
}
let noticeTimer;
function closeAlertNotice(){
  clearTimeout(noticeTimer);
  $("alert-notice").hidden=true;
}
function announceAlerts(entries, test=false){
  if(!entries.length)return;
  $("new-announcement").textContent=entries.length===1?"Nueva alerta: "+entries[0].title:entries.length+" nuevas alertas.";
  const visible=entries.filter(item=>test || item.code==="door_open" || /^(warning|warn|aviso|advertencia|alerta|critical|error|critica|crítica|riesgo)$/i.test(item.level));
  if(!visible.length)return;
  const latest=visible[visible.length-1], notice=$("alert-notice");
  $("alert-notice-label").textContent=test?"Prueba local":labels[latest.profile]+(visible.length>1?" · "+visible.length+" avisos":"");
  $("alert-notice-text").textContent=latest.title;
  notice.hidden=false;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{if(!notice.matches(":focus-within")&&!notice.matches(":hover"))closeAlertNotice();},11000);
}
$("alert-notice-dismiss").addEventListener("click",closeAlertNotice);
$("alert-notice-inbox").addEventListener("click",()=>{
  $("alert-zone").value="";
  $("alert-status").value="all";
  renderAlerts();
  closeAlertNotice();
});
function publish(entries) {
  if (!entries.length) return false;
  storeJournal([...journal(), ...entries]);
  queueRemoteAlerts(entries);
  entries.forEach(item=>{deliveryKnown.add(item.id);notifyDevice(item);});
  if(deliveryKnown.size>300)deliveryKnown=new Set([...deliveryKnown].slice(-150));
  announceAlerts(entries);
  return true;
}
function renderAlerts() {
  const items = (isViewer()?remoteInbox.map(item=>({...item,seen:remoteSeen.has(item.id)})):journal()).filter(x => ids.includes(x.profile));
  const zone = $("alert-zone").value, mark = $("alert-status").value;
  $("summary-alerts").textContent = $("quick-unread").textContent = $("unread").textContent = items.filter(x => !x.seen).length;
  const unread=items.filter(x=>!x.seen).length;
  $("home-alerts")?.toggleAttribute("data-home-fault",unread>0);
  $("home-alerts")?.setAttribute("aria-label","Alarmas: "+unread+" avisos pendientes");
  displayedAlerts = items.filter(a => (!hub || !zone || zone === a.profile) && (mark === "all" || (mark === "seen") === Boolean(a.seen))).reverse();
  $("ack-all").disabled = !displayedAlerts.some(a => !a.seen);
  const list = $("alerts");
  const focusId = list.contains(document.activeElement) ? document.activeElement.dataset.alert : null;
  list.replaceChildren();
  if (!displayedAlerts.length) { list.append(el("li", "No hay alertas para este filtro.", "empty")); return; }
  for (const alert of displayedAlerts) {
    const li = el("li");
    const level = alert.level.toLowerCase();
    li.className = ["warning","warn","aviso","advertencia","alerta"].includes(level) ? "warning"
      : ["critical","error","critica","crítica","riesgo"].includes(level) ? "critical" : "";
    const body = el("div");
    body.append(el("small", labels[alert.profile] + " · " + clock(alert.time) + " · " + (alert.seen ? "Revisada" : "Sin revisar")), el("strong", alert.title), el("p", alert.description));
    li.append(body);
    if (!alert.seen) {
      const btn = el("button", "Marcar revisada"); btn.type = "button"; btn.dataset.alert = alert.id;
      btn.addEventListener("click", () => { markSeen([alert.id]); $("alert-status").focus(); });
      li.append(btn);
      if (alert.id === focusId) requestAnimationFrame(() => btn.focus());
    }
    list.append(li);
  }
}
function markSeen(alertIds) {
  if(isViewer()) alertIds.forEach(id=>remoteSeen.add(id));
  else storeJournal(journal().map(item => alertIds.includes(item.id) ? { ...item, seen: true } : item));
  renderAlerts();
}
function renderStatus() {
  $("time").textContent = running ? "Avance automático activo" : "Avance automático detenido";
  $("speed").value=String(speed);
  $("run").textContent = running ? "Pausar todo" : "Reanudar todo";
  $("run-status").textContent = running ? "Simulando" : "En pausa";
  $("run-status").dataset.paused = String(!running);
  renderCameras();
}
const svgNS = "http://www.w3.org/2000/svg";
function svgNode(svg, name, attrs, str) {
  const node = document.createElementNS(svgNS,name);
  for (const [key,val] of Object.entries(attrs)) node.setAttribute(key, val);
  if (str !== undefined) node.textContent = str;
  svg.append(node);
  return node;
}
const profileKey="lemar:ambiental:perfil-local:v1";
const accents=["jade","lima","cian","ambar","violeta","fucsia"];
const fallbackProfile={name:"",area:"",accent:"cian",photo:""};
const cleanText=(value,len)=>typeof value==="string"?value.trim().slice(0,len):"";
const validProfilePhoto=pic=>typeof pic==="string"&&pic.length<180000&&/^data:image\/webp;base64,[a-z0-9+/=]+$/i.test(pic);
function loadProfile(){
  try {
    const p=JSON.parse(localStorage.getItem(profileKey) || "{}")||{};
    return {name:cleanText(p.name,42),area:cleanText(p.area,38),accent:accents.includes(p.accent)?p.accent:"cian",photo:validProfilePhoto(p.photo)?p.photo:""};
  }catch{return {...fallbackProfile};}
}
let operator=loadProfile(),photoDraft=operator.photo, photoRevision=0;
function saveProfile(){
 try {localStorage.setItem(profileKey,JSON.stringify(operator));return true;}catch{return false;}
}
function paintAvatars(){
 const initials=operator.name?operator.name.split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join("").toLocaleUpperCase("es-AR"):"LC";
 for(const img of document.querySelectorAll("[data-profile-photo]")){
   const draft=img.closest("#profile-dialog")?photoDraft:operator.photo;
   img.hidden=!draft;img.nextElementSibling.hidden=!!draft;img.nextElementSibling.textContent=initials;
   if(draft){if(img.getAttribute("src")!==draft)img.src=draft;}else img.removeAttribute("src");
 }
}
function paintProfile(){
  document.documentElement.dataset.accent=operator.accent;
  const name=operator.name||"Operador local";
  document.querySelectorAll("[data-profile-name]").forEach(x=>{x.textContent=name;x.title=operator.area?name+" · "+operator.area:name;});
  document.querySelectorAll("[data-color]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.color===operator.accent)));
  paintAvatars();
}
function initProfile(){
  const dialog=$("profile-dialog");
  for(const b of document.querySelectorAll("[data-open-profile]"))b.addEventListener("click",()=>{
    photoRevision++;photoDraft=operator.photo;$("profile-save").disabled=false;
    $("profile-name").value=operator.name;$("profile-area").value=operator.area;$("profile-upload").value="";$("profile-feedback").textContent="";
    paintAvatars();dialog.showModal();$("profile-name").focus();
  });
  $("profile-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>{photoRevision++;});
  document.querySelectorAll("[data-color]").forEach(b=>b.addEventListener("click",()=>{
    operator.accent=b.dataset.color;
    $("profile-feedback").textContent=saveProfile()?"Color aplicado.":"Color aplicado para esta ventana.";
    paintProfile();
  }));
  $("profile-remove").addEventListener("click",()=>{
    photoRevision++;photoDraft="";$("profile-save").disabled=false;$("profile-upload").value="";paintAvatars();$("profile-feedback").textContent="Confirmá con Guardar perfil.";
  });
  $("profile-upload").addEventListener("change",async ()=>{
    const item=$("profile-upload").files[0];if(!item)return;
    const seq=++photoRevision;
    $("profile-save").disabled=true;
    let picture;
    try {
      if(item.size>8000000||!["image/png","image/jpeg","image/webp"].includes(item.type))throw Error("Elegí una foto JPG, PNG o WebP de hasta 8 MB.");
      picture=await createImageBitmap(item);
      if(seq!==photoRevision)return;
      const canvas=document.createElement("canvas");canvas.width=160;canvas.height=160;
      const side=Math.min(picture.width,picture.height); if(!side)throw Error("El archivo no contiene una imagen válida.");
      canvas.getContext("2d").drawImage(picture,(picture.width-side)/2,(picture.height-side)/2,side,side,0,0,160,160);
      const photo=canvas.toDataURL("image/webp",0.82);if(!validProfilePhoto(photo))throw Error("No se pudo preparar la foto.");
      photoDraft=photo;paintAvatars();$("profile-feedback").textContent="Foto lista. Confirmá con Guardar perfil.";
    }catch(e){if(seq===photoRevision)$("profile-feedback").textContent=e instanceof DOMException?"No se pudo abrir la foto.":(e.message||"No se pudo abrir la foto.");}
    finally{picture?.close();if(seq===photoRevision)$("profile-save").disabled=false;}
  });
  $("profile-form").addEventListener("submit",e=>{
    e.preventDefault();
    operator.name=cleanText($("profile-name").value,42);operator.area=cleanText($("profile-area").value,38);
    operator.photo=photoDraft;const stored=saveProfile();paintProfile();dialog.close();
    feedback(stored?"Perfil local actualizado.":"Perfil actualizado solo para esta ventana. No se pudo guardar.");
  });
  addEventListener("storage",e=>{if(e.key===profileKey){operator=loadProfile();if(!dialog.open)photoDraft=operator.photo;paintProfile();}});
  paintProfile();
}
const ringViews=[];
function initOverview(){
 const meter=document.createElementNS(svgNS,"svg");
 meter.setAttribute("viewBox","0 0 110 110");meter.setAttribute("role","img");
 for(const [i,id] of ids.entries()){
   const r=47-i*10;
   svgNode(meter,"circle",{cx:55,cy:55,r,class:"overview-track"});
   ringViews.push({id,node:svgNode(meter,"circle",{cx:55,cy:55,r,class:"overview-arc overview-arc-"+i,pathLength:100,transform:"rotate(-90 55 55)"})});
 }
 svgNode(meter,"circle",{cx:55,cy:55,r:5,class:"overview-center"});
 $("overview-rings").append(meter);
 $("summary-metrics").textContent=ids.reduce((n,id)=>n+PROFILES[id].metrics.length,0);
}
function renderOverview(){
 let active=0,total=0;
 const captions=[];
 for(const {id,node} of ringViews){
  const m=PROFILES[id].actuators;const n=m.filter(a=>sessions[id].state.actuators[a.id]).length;
  active+=n;total+=m.length;
  node.setAttribute("stroke-dasharray",(100*n/m.length)+" 100");
  captions.push(labels[id]+": "+n+" de "+m.length);
 }
 if(ringViews.length)$("overview-rings").firstElementChild.setAttribute("aria-label",captions.join(" · "));
 $("summary-actuators").textContent=active+" / "+total;
 $("summary-cameras").textContent=ids.filter(id=>!sessions[id].state.activeEvents.includes("corte")).length+" / "+ids.length;
}
function initVisualEffects(){
 if(location.hash==="#windows"&&!panelWindow) $("windows").open=true;
 document.querySelector('.rail a[href="#windows"]')?.addEventListener("click",()=>{$("windows").open=true;});
 if(!("IntersectionObserver" in window))return;
 const reveal=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add("section-enter");reveal.unobserve(e.target);}}),{threshold:.04});
 document.querySelectorAll(".environment,.quick-card,#curvas,#camaras,#bandeja").forEach(x=>reveal.observe(x));
}
const chartCards = [];
const cameraCards = [];
function initCharts() {
  for (const id of ids) {
    const group = el("section", undefined, "curve-group");
    group.dataset.env = id;
    if (hub) group.append(el("h3", labels[id]));
    const grid = el("div", undefined, "curve-grid");
    for (const metric of PROFILES[id].metrics) {
      const card = el("article", undefined, "curve-card");
      const heading = el("div", undefined, "curve-heading");
      const value = el("strong");
      heading.append(el("h4", metric.label), value);
      const chart = el("div", undefined, "chart");
      chart.tabIndex=0;
      chart.setAttribute("role","group");
      chart.setAttribute("aria-label",metric.label+"; usá las flechas para recorrer las lecturas");
      const cursor=el("output",undefined,"curve-cursor");cursor.hidden=true;
      const trace={id,metric,value,chart,cursor,selection:null};
      chart.addEventListener("pointermove",e=>{
        if(e.pointerType==="touch")return;
        const rect=chart.getBoundingClientRect(), points=sessions[id].history;
        const start=points[0].time,end=Math.max(start+10,points.at(-1).time);
        const ratio=Math.min(1,Math.max(0,((e.clientX-rect.left)*290/Math.max(1,rect.width)-8)/226));
        const time=start+(end-start)*ratio;
        trace.selection=points.reduce((best,point)=>Math.abs(point.time-time)<Math.abs(best-time)?point.time:best,points[0].time);
        requestChart();
      });
      chart.addEventListener("pointerleave",()=>{if(document.activeElement!==chart){trace.selection=null;requestChart();}});
      chart.addEventListener("blur",()=>{trace.selection=null;requestChart();});
      chart.addEventListener("keydown",e=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
        e.preventDefault();
        const points=sessions[id].history;
        const i=trace.selection===null?points.length-1:Math.max(0,points.findIndex(x=>x.time===trace.selection));
        const j=e.key==="Home"?0:e.key==="End"?points.length-1:Math.max(0,Math.min(points.length-1,i+(e.key==="ArrowLeft"?-1:1)));
        trace.selection=points[j].time;requestChart();
      });
      card.append(heading, chart);
      grid.append(card);
      chartCards.push(trace);
    }
    group.append(grid);
    $("chart").append(group);
  }
}
function renderChart() {
  if(panelWindow && panelWindow!=="curvas") return;
  for (const {id, metric:m, chart, value,cursor,selection} of chartCards) {
    const {history, state} = sessions[id];
    const decimals = m.decimals || 0;
    const width=290, height=126, left=8, right=width-56, top=12, bottom=height-24;
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Curva de " + m.label + " · " + labels[id]);
    const current = state.values[m.id];
    value.textContent = Number.isFinite(current) ? fmt(current, decimals) + (m.unit ? " " + m.unit : "") : "—";
    const start = history[0].time;
    const end = Math.max(history[history.length-1].time, start + 10);
    const x = t => left + (t-start)/(end-start)*(right-left);
    const points = history.filter(p => Number.isFinite(p.values[m.id]));
    const readings = points.map(p => p.values[m.id]);
    const low = readings.length ? Math.min(...readings) : m.min;
    const high = readings.length ? Math.max(...readings) : m.max;
    const pad = Math.max((high-low)*.12, m.id === "luz" ? 100 : m.id === "consumo" ? 20 : 1);
    const min = Math.max(m.min, Math.floor(low-pad)), max = Math.max(min+1, Math.ceil(high+pad));
    const y = val => bottom - (val-min)/(max-min)*(bottom-top);
    for (let i=0;i<=2;i++) {
      const n = min+(max-min)*i/2, gy = y(n);
      svgNode(svg,"line",{x1:left,y1:gy,x2:right,y2:gy,class:"grid"});
      svgNode(svg,"text",{x:right+5,y:gy+4},fmt(n, Number.isInteger(n)?0:1));
    }
    for (let i=0;i<=2;i++) {
      const gx = left + (right-left)*i/2;
      svgNode(svg,"line",{x1:gx,y1:top,x2:gx,y2:bottom,class:"grid"});
      svgNode(svg,"text",{x:gx,y:height-6,"text-anchor":i===0?"start":i===2?"end":"middle"},shortClock(Math.round(start+(end-start)*i/2)));
    }
    if (points.length) {
      const area=points.map(p=>x(p.time)+","+y(p.values[m.id])).join(" ");
      svgNode(svg,"polygon",{class:"curve-area",points:x(points[0].time)+","+bottom+" "+area+" "+x(points.at(-1).time)+","+bottom});
      if (m.id==="consumo") for(const sample of points.slice(-16)) svgNode(svg,"line",{class:"curve-bar",x1:x(sample.time),x2:x(sample.time),y1:bottom,y2:y(sample.values[m.id])});
      svgNode(svg,"polyline",{class:"trace",points:points.map(p => x(p.time)+","+y(p.values[m.id])).join(" ")});
      const last=points[points.length-1];
      svgNode(svg,"circle",{class:"dot",cx:x(last.time),cy:y(last.values[m.id]),r:3.5});
    }
    const focused=selection===null?null:points.find(p=>p.time===selection);
    cursor.hidden=!focused;
    if(focused){
      const line=x(focused.time);
      svgNode(svg,"line",{class:"curve-guide",x1:line,x2:line,y1:top,y2:bottom});
      svgNode(svg,"circle",{class:"dot",cx:line,cy:y(focused.values[m.id]),r:4});
      const message=shortClock(focused.time)+" · "+fmt(focused.values[m.id],decimals)+(m.unit?" "+m.unit:"");
      if(cursor.textContent!==message)cursor.textContent=message;
    }
    chart.replaceChildren(svg,cursor);
  }
}
const scenes = {
  invernadero: "M8 103H292M20 103V61L75 19H225L280 61V103M20 61H280M75 19L55 61V103M225 19L245 61V103M150 19V103M34 94L79 72H221L267 94M85 100L108 72M216 100L192 72M124 100L134 72M177 100L166 72",
  camara: "M15 104H285M30 104V21H270V104M65 24V94H236V24M65 47H236M65 70H236M85 40V30H117V40ZM134 40V30H166V40ZM183 40V30H215V40ZM85 64V54H117V64ZM134 64V54H166V64ZM183 64V54H215V64ZM85 87V77H117V87ZM134 87V77H166V87ZM183 87V77H215V87Z",
  oficina: "M15 103H285M26 99V21H274V99M45 34H113V67H45ZM79 34V67M140 80H240M148 81V103M232 81V103M173 49H218V71H173ZM195 72V79M78 102V81H105V102M131 21V72"
};
function initCameras() {
  for (const id of ids) {
    const card = el("article", undefined, "camera-card");
    const heading = el("div", undefined, "camera-heading");
    const badge = el("strong", "", "camera-state");
    heading.append(el("h3", labels[id]), badge);
    const view = el("div", undefined, "camera-view");
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 300 120");
    svg.setAttribute("aria-hidden", "true");
    svgNode(svg,"path",{d:scenes[id]});
    view.append(svg);
    const empty = el("span", "Sin señal simulada");
    empty.hidden = true;
    view.append(empty);
    const info = el("p", "", "camera-meta");
    card.dataset.env = id;
    card.append(heading, view, info);
    $("camera-grid").append(card);
    cameraCards.push({id, card, svg, badge, info, empty});
  }
}
function renderCameras() {
  if(panelWindow && panelWindow!=="camaras") return;
  for (const {id, card, svg, badge, info, empty} of cameraCards) {
    const state = sessions[id].state;
    const noSignal = state.activeEvents.includes("corte");
    card.dataset.signal = noSignal ? "off" : "on";
    card.dataset.light = state.values.luz < (id === "oficina" ? 100 : 3000) ? "low" : "normal";
    empty.hidden = !noSignal;
    svg.classList.toggle("no-signal", noSignal);
    badge.textContent = noSignal ? "Sin señal" : running ? "Simulada" : "En pausa";
    info.textContent = clock(state.time) + " · " + (noSignal ? "Corte eléctrico de prueba" : state.activeEvents.includes("puerta") ? "Puerta abierta" : "Vista del ambiente");
  }
}
function requestChart() {
  if (chartNeedsFrame) return;
  chartNeedsFrame = true;
  requestAnimationFrame(() => { chartNeedsFrame = false; renderChart(); });
}
const homeNow = new Map();
let lastHomeRange = "";
function initHomeReadings() {
  const select=$("home-zone"), period=$("home-period");
  for(const id of ids){
    select.add(new Option(labels[id],id));
    const row=el("tr"), name=el("th",labels[id]);name.scope="row";
    const t=el("td"),h=el("td"),a=el("td");
    row.append(name,t,h,a);$("home-now-body").append(row);homeNow.set(id,{t,h,a});
  }
  select.addEventListener("change",renderHomePeriod);
  const wifi=$("lc-topology-wifi");
  if(wifi)new MutationObserver(renderHomeUtilities).observe(wifi,{attributes:true,attributeFilter:["aria-checked"]});
  period.addEventListener("change",renderHomePeriod);
  document.addEventListener("tago-section-change",renderHomePeriod);
  document.addEventListener("click",e=>{if(e.target.closest('[role="tab"]'))renderHomePeriod();});
}
function renderHomeReadings(){
  for(const [id,view] of homeNow){
    const state=sessions[id].state;
    const vals=[fmt(state.values.temperatura,1)+" °C",fmt(state.values.humedad,1)+" %",Object.values(state.actuators).filter(Boolean).length+"/"+PROFILES[id].actuators.length];
    [view.t,view.h,view.a].forEach((node,i)=>{if(node.textContent!==vals[i])node.textContent=vals[i];});
  }
  renderHomeUtilities();
  if(!$("tago-home-period").hidden)renderHomePeriod();
}
function renderHomeUtilities(){
  if(!$("home-run-state"))return;
  const run=$("home-run-state");
  const status=running?"Simulación activa":"Simulación en pausa";
  if(run.textContent!==status)run.textContent=status;
  run.toggleAttribute("data-paused",!running);
  const cuts=ids.filter(id=>sessions[id].state.activeEvents.includes("corte"));
  const wifiOff=$("lc-topology-wifi")?.getAttribute("aria-checked")==="false";
  const power=$("home-power"), circuit=$("home-circuit");
  const powerText=cuts.length?(cuts.length===ids.length?"Cortada":"Corte en "+cuts.length+" ambiente"+(cuts.length===1?"":"s")):"Disponible";
  if(power.lastElementChild.textContent!==powerText)power.lastElementChild.textContent=powerText;
  power.toggleAttribute("data-home-fault",cuts.length>0);
  const pumping=ids.some(id=>sessions[id].state.actuators.riego===true);
  const waterStatus="Sin medición"+(pumping?" · riego activo":"");
  const water=$("home-water").lastElementChild;
  if(water.textContent!==waterStatus)water.textContent=waterStatus;
  const fault=Boolean(cuts.length||wifiOff);
  circuit.toggleAttribute("data-home-fault",fault);
  const state=$("home-circuit-state"), stateText=fault?"Falla":"OK";
  if(state.textContent!==stateText)state.textContent=stateText;
  const detail=["Circuito",...(cuts.length?["corte en "+cuts.map(id=>labels[id]).join(", ")]:[]),...(wifiOff?["Wi-Fi virtual desconectado"]:[])].join(" · ");
  if(circuit.getAttribute("aria-label")!==detail)circuit.setAttribute("aria-label",detail);
}
function renderHomePeriod(){
  const id=$("home-zone")?.value;
  if(!ids.includes(id)||!historyView)return;
  const answer=historyView.readPeriod(id,sessions[id].state.time,$("home-period").value);
  const summaryKey=JSON.stringify([id,answer]);
  if(summaryKey===lastHomeRange)return;lastHomeRange=summaryKey;
  const table=$("home-period-table"), rows=$("home-period-body"), status=$("home-period-status");
  table.hidden=!answer?.covered;rows.replaceChildren();
  if(!answer){status.textContent="El historial completo está en el equipo que genera la simulación.";return;}
  const display=iso=>iso.split("-").reverse().join("/");
  const interval=answer.from===answer.to?display(answer.from):display(answer.from)+" a "+display(answer.to);
  status.textContent=interval+" · "+answer.covered+"/"+answer.expected+" días con datos"+(answer.covered?".":" · Todavía no hay lecturas.");
  if(!answer.covered)return;
  for(const metric of PROFILES[id].metrics){
    const data=answer.result[metric.id];
    const format=x=>data?fmt(data[x],metric.decimals||0)+(metric.unit?" "+metric.unit:""):"—";
    const r=el("tr"), title=el("th",metric.label);title.scope="row";
    r.append(title,el("td",format("min")),el("td",format("max")));rows.append(r);
  }
}
const calendarFormat=new Intl.DateTimeFormat("es-AR",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
let shownMinute=null,shownSeconds=0,viewMinuteStart=0;
function paintSimulationClock(){
  const minute=sessions[ids[0]].state.time, now=Date.now();
  if(shownMinute!==minute){shownMinute=minute;shownSeconds=0;viewMinuteStart=now;}
  if(running)shownSeconds=Math.max(shownSeconds,clockFraction(now-(isViewer()?viewMinuteStart:lastTickMs)));
  const pageClock=simulationClock(minute);
  const ss=String(shownSeconds).padStart(2,"0");
  const face=$("lc-clock-face"), second=$("lc-clock-second");
  if(second&&second.textContent!==ss)second.textContent=ss;
  if($("lc-clock-hour").textContent!==pageClock.hour)$("lc-clock-hour").textContent=pageClock.hour;
  if($("lc-clock-minute").textContent!==pageClock.minute)$("lc-clock-minute").textContent=pageClock.minute;
  const day="DÍA "+pageClock.day;
  if($("lc-clock-day").textContent!==day)$("lc-clock-day").textContent=day;
  const label=labels[ids[0]]+": día "+pageClock.day+", "+pageClock.hour+":"+pageClock.minute+":"+ss+" simuladas";
  if(face.getAttribute("aria-label")!==label)face.setAttribute("aria-label",label);
}
function renderValues() {
  circuitView?.update();
  topologyView?.update();
  paintSimulationClock();
  renderHomeReadings();
  $("lc-clock-zone").textContent=labels[ids[0]];
  const calendar=$("lc-calendar");
  const date=historyView?.dateAt(ids[0],sessions[ids[0]].state.time);
  if(calendar&&date){
    calendar.dateTime=date;
    const dayPrefix=isViewer()?"Fecha del dispositivo: ":"Fecha simulada: ";
    const value=dayPrefix+calendarFormat.format(new Date(date+"T00:00:00Z"));
    if(calendar.textContent!==value) calendar.textContent=value;
  }
  for (const id of ids) {
    const state=sessions[id].state, p=PROFILES[id], view=panels.get(id);
    view.clock.textContent=clock(state.time);
    const active=p.actuators.filter(a=>state.actuators[a.id]).length;
    view.gaugeText.textContent=active+"/"+p.actuators.length;
    view.gaugeBar.setAttribute("stroke-dasharray",100*active/p.actuators.length+" 100");
    view.gauge.setAttribute("aria-label",active+" de "+p.actuators.length+" actuadores encendidos");
    for (const m of p.metrics) {
      const value=state.values[m.id];
      view.metrics[m.id].number.textContent=fmt(value,m.decimals || 0);
      view.metrics[m.id].dial?.update(value);
    }
    for (const a of p.actuators) {
      const item=view.actuators[a.id], on=!!state.actuators[a.id];
      item.classList.toggle("is-on",on);
      item.lastElementChild.textContent=on ? "● Encendido" : "○ Apagado";
    }
    view.mode.value=state.mode;
    view.mode.disabled=isBlocked();
    view.modeNote.textContent=state.mode==="histeresis" ? "Usa una banda alrededor del objetivo." : "Actúa al cruzar el límite elegido.";
    for(const c of p.controls) {
      const {input,out,arc,face}=view.controls[c.id];
      const value=state.setpoints[c.id], fraction=(value-c.min)/(c.max-c.min);
      const text=fmt(value,Number.isInteger(c.step)?0:1)+" "+c.unit;
      input.disabled=isBlocked();
      face.classList.toggle("is-readonly",isBlocked());
      out.textContent=text;
      input.value=value;
      input.setAttribute("aria-valuetext",text);
      arc.setAttribute("stroke-dasharray",Math.max(0,fraction)*DIAL_SWEEP/3.6+" 100");
    }
    for(const e of p.events) {view.events[e.id].disabled=isBlocked();view.events[e.id].setAttribute("aria-checked",String(state.activeEvents.includes(e.id)));}
    view.reset.disabled=isViewer();
  }
  for(const id of ["run","speed"]) $(id).disabled=isBlocked();
  $("advance").disabled=isViewer();
  for(const button of windowButtons.values()) button.disabled=isViewer()||!sharedLocally;
  renderStatus();
  renderOverview();
  requestChart();
}
function feedback(message) { $("feedback").textContent=message; }
function setState(id,fn,message) {
  const s=sessions[id];
  s.state=fn(s.state);
  const added=publish(acceptAlerts(id));
  persist(true);
  renderValues();
  if(added) renderAlerts();
  if(message) feedback(labels[id]+": "+message+(running?".":". En pausa; usá +1 min para ver la respuesta del modelo."));
}
function addSection(card,title,node) {
  const section=el("section",undefined,"environment-controls");
  section.append(el("h4",title),node);
  card.append(section);
  return section;
}
function initEnvironments() {
  ids.forEach((id,index)=>{
    const p=PROFILES[id], state=sessions[id].state;
    const card=el("article",undefined,"panel environment");
    card.id="ambiente-"+id;
    card.dataset.env=id;
    card.setAttribute("aria-labelledby","title-"+id);
    const header=el("div",undefined,"environment-head");
    const name=el("h3",labels[id]); name.id="title-"+id;
    const time=el("time",undefined,"environment-clock");
    const gauge=document.createElementNS(svgNS,"svg");
    gauge.setAttribute("viewBox","0 0 50 50");gauge.setAttribute("role","img");gauge.setAttribute("class","environment-gauge");
    svgNode(gauge,"circle",{cx:25,cy:25,r:20,class:"gauge-track"});
    const gaugeBar=svgNode(gauge,"circle",{cx:25,cy:25,r:20,pathLength:100,class:"gauge-bar",transform:"rotate(-90 25 25)"});
    const gaugeText=svgNode(gauge,"text",{x:25,y:28,"text-anchor":"middle"});
    header.append(el("span","0"+(index+1),"environment-index"),name,time,gauge);
    const metricGrid=el("div",undefined,"metrics");
    const view={clock:time,gauge,gaugeBar,gaugeText,metrics:{},actuators:{},controls:{},events:{}};
    card.append(header,el("p",p.description,"environment-description"),metricGrid);
    for(const m of p.metrics) {
      const metric=el("div",undefined,"metric"), value=el("strong"), number=el("b");
      value.append(number,el("small",m.unit));
      metric.append(el("span",m.label));
      const dial=consoleScale(m.id)?makeReadingDial(m):null;
      if(dial){metric.classList.add("lc-meter");metric.append(dial.element);}
      else metric.classList.add("lc-readout");
      metric.append(value);metricGrid.append(metric);view.metrics[m.id]={number,dial};
    }
    const modeLabel=el("label","Estrategia","control-mode"), mode=el("select");
    mode.add(new Option("Histéresis","histeresis")); mode.add(new Option("Umbral único","umbral"));
    mode.addEventListener("change",()=>{
      const value=mode.value;
      controlInput({type:"mode",area:id,value},()=>setState(id,s=>setMode(s,value),"estrategia aplicada"));
    });
    modeLabel.append(mode);view.mode=mode;
    const settings=addSection(card,"Control automático",modeLabel);
    view.modeNote=el("p",undefined,"muted");settings.append(view.modeNote);
    const controls=el("div",undefined,"controls");settings.append(controls);
    for(const c of p.controls) {
      const tile=el("div",undefined,"setpoint-dial"), label=el("label",c.label),
        input=el("input",undefined,"setpoint-range"), out=el("output"),
        face=el("div",undefined,"setpoint-face");
      input.type="range"; input.id="input-"+id+"-"+c.id; input.min=c.min; input.max=c.max; input.step=c.step;input.value=state.setpoints[c.id];
      label.htmlFor=input.id;
      out.htmlFor=input.id;
      out.setAttribute("aria-hidden","true");
      const meter=document.createElementNS(svgNS,"svg");
      meter.setAttribute("viewBox","0 0 100 100");
      meter.setAttribute("aria-hidden","true");
      const circle={cx:50,cy:50,r:41,pathLength:100,transform:"rotate("+(DIAL_START-90)+" 50 50)"};
      svgNode(meter,"circle",{...circle,class:"setpoint-ring-track","stroke-dasharray":DIAL_SWEEP/3.6+" 100"});
      const arc=svgNode(meter,"circle",{...circle,class:"setpoint-ring-value","stroke-dasharray":"0 100"});
      let queuedTarget;
      const commit=(value,message)=>{
        if(!isViewer())return transact(()=>setState(id,s=>setSetpoint(s,c.id,value),message));
        if(isBlocked())return;
        clearTimeout(queuedTarget);
        const room=remoteSync.room;
        queuedTarget=setTimeout(()=>{if(remoteSync?.room===room && remoteSync.canControl)remoteSync.sendCommand({type:"target",area:id,key:c.id,value});},220);
      };
      input.addEventListener("input",()=>commit(Number(input.value)));
      input.addEventListener("change",()=>commit(Number(input.value),c.label+" actualizada"));
      const point=e=>{
        const rect=face.getBoundingClientRect(),r=rect.width/2;
        return {x:e.clientX-rect.left-r,y:e.clientY-rect.top-rect.height/2,r};
      };
      face.addEventListener("pointerdown",e=>{
        if(isBlocked() || e.button!==0 || !e.isPrimary) return;
        const {x,y,r}=point(e);
        if(Math.hypot(x,y)<r*.62 || Math.hypot(x,y)>r) return;
        face.setPointerCapture(e.pointerId);
        commit(dialValue(x,y,c.min,c.max,c.step));
      });
      face.addEventListener("pointermove",e=>{
        if(isBlocked() || !face.hasPointerCapture(e.pointerId)) return;
        const {x,y,r}=point(e);
        if(Math.hypot(x,y)<r*.3) return;
        const value=dialValue(x,y,c.min,c.max,c.step);
        if(value!==sessions[id].state.setpoints[c.id]) commit(value);
      });
      const rangeLabel=el("span",fmt(c.min,Number.isInteger(c.step)?0:1)+"–"+fmt(c.max,Number.isInteger(c.step)?0:1),"setpoint-limits");
      rangeLabel.setAttribute("aria-hidden","true");
      face.append(meter,out);
      tile.append(label,input,face,rangeLabel);controls.append(tile);view.controls[c.id]={input,out,arc,face};
    }
    const outputs=el("ul",undefined,"actuators");
    for(const a of p.actuators) {
      const li=el("li");li.append(el("span",a.label),el("span"));outputs.append(li);view.actuators[a.id]=li;
    }
    addSection(card,"Actuadores",outputs);
    const events=el("div",undefined,"events");
    for(const e of p.events) {
      const button=el("button",e.label,"lc-switch");button.type="button";button.setAttribute("role","switch");button.setAttribute("aria-label",e.label);button.setAttribute("aria-checked","false");button.id="event-"+id+"-"+e.id;
      button.addEventListener("click",()=>{
        const value=!sessions[id].state.activeEvents.includes(e.id);
        controlInput({type:"event",area:id,key:e.id,value},()=>setState(id,s=>toggleEvent(s,e.id),(!sessions[id].state.activeEvents.includes(e.id)?"activado ":"desactivado ")+e.label));
      });
      events.append(button);view.events[e.id]=button;
    }
    addSection(card,"Escenarios",events);
    const reset=el("button","Reiniciar este ambiente","reset-env");reset.type="button";
    reset.addEventListener("click",()=>transact(()=>{
      sessions[id]=session(id);historyView?.reset(id,sessions[id].history[0]);persist(true);renderValues();feedback(labels[id]+": reiniciado a las 08:00.");
    }));
    card.append(reset);view.reset=reset;
    panels.set(id,view);$("environment-grid").append(card);
  });
}
function advance(ticks,urgent=false) {
  const added = [];
  for (const id of ids) {
    const s=sessions[id];
    const capture=s.history.slice();
    for (let k=0;k<ticks;k++) {
      s.state=step(s.state);
      s.history.push({ time:s.state.time, values:s.state.values });
      capture.push(s.history.at(-1));
      if(s.history.length>91) s.history.shift();
    }
    historyView?.capture(id,capture);
    added.push(...acceptAlerts(id));
  }
  const published=publish(added);
  persist(urgent);
  renderValues();
  if (published) renderAlerts();
}
document.title = title; $("brand").textContent = title;
$("alert-zone").hidden = false;
$("alert-zone").add(new Option("Todos los ambientes",""));
for(const id of ids) $("alert-zone").add(new Option(labels[id],id));
$("alert-scope").textContent="Alertas ficticias de los ambientes de este panel.";
$("speed").value=String(speed);
$("run").addEventListener("click",()=>controlInput({type:"run",value:!running},()=>{
  running=!running;lastTickMs=Date.now();persist(true);renderValues();
  feedback(running?"Avance automático reanudado en todos los ambientes.":"Todos los ambientes en pausa. Podés cambiar ajustes o avanzar un minuto a mano.");
}));
$("advance").addEventListener("click",()=>transact(()=>{lastTickMs=Date.now();advance(1,true);feedback("Avanzó un minuto en todos los ambientes.");}));
$("speed").addEventListener("change",e=>{const value=Number(e.target.value);controlInput({type:"speed",value},()=>{
  speed=value;persist(true);renderValues();
  feedback("Velocidad ×"+speed+(running?".":". Se aplica al reanudar."));
});});
$("alert-status").addEventListener("change",renderAlerts);
$("alert-zone").addEventListener("change",renderAlerts);
$("ack-all").addEventListener("click",()=>markSeen(displayedAlerts.map(item=>item.id)));
addEventListener("storage",e=>{
  if(sharedLocally && e.key===stateKey && !isViewer()){restore();renderValues();remoteSync?.changed();}
  if(e.key===alertsPrefKey){alertsEnabled=e.newValue==="on";paintAlertsPreference();}
  if(!isViewer() && (e.key===journalKey || e.key===null)) {
    localJournal.splice(0);
    const items=journal().filter(x=>ids.includes(x.profile));
    const fresh=items.filter(item=>!deliveryKnown.has(item.id));
    queueRemoteAlerts(fresh);
    const unread=fresh.filter(item=>!item.seen);
    for(const item of unread) notifyDevice(item);
    announceAlerts(unread);
    deliveryKnown=new Set(items.map(item=>item.id));renderAlerts();
  }
});
deliveryKnown=new Set(journal().filter(x=>ids.includes(x.profile)).map(x=>x.id));
paintAlertsPreference();
document.addEventListener("pointerdown",()=>{if(alertsEnabled)unlockAudio();},{passive:true});
document.addEventListener("keydown",()=>{if(alertsEnabled)unlockAudio();});
$("device-alerts").addEventListener("click",async ()=>{
  alertsEnabled=!alertsEnabled;
  try{localStorage.setItem(alertsPrefKey,alertsEnabled?"on":"off");}catch{}
  if(!alertsEnabled){paintAlertsPreference("Avisos del dispositivo desactivados. La bandeja sigue disponible.");return;}
  unlockAudio();
  paintAlertsPreference("El sonido y las notificaciones dependen de los permisos de este dispositivo.");
  if("Notification" in window){
    try {
      const permission=Notification.permission==="default"?await Notification.requestPermission():Notification.permission;
      if(alertsEnabled) paintAlertsPreference(permission==="granted"?"Notificaciones autorizadas. Usá «Probar aviso» para comprobarlas.":"Notificaciones sin permiso. Los avisos siguen apareciendo en la bandeja.");
    }catch{}
  }
});
$("device-test").addEventListener("click",()=>{
  const item={id:"prueba",title:"Esta es una alerta de prueba."};
  unlockAudio();notifyDevice(item,true);announceAlerts([item],true);
  const allowed="Notification" in window && Notification.permission==="granted";
  $("device-note").textContent=allowed
    ?"Prueba en pantalla. Si Windows no muestra un aviso, revisá sus permisos de notificación."
    :"Prueba en pantalla. Para ver avisos de Windows, permití las notificaciones de este sitio en el navegador.";
});
let installPrompt=null;
let installedInThisWindow=false;
const installedMode=matchMedia("(display-mode: standalone)");
const installedFullscreen=matchMedia("(display-mode: fullscreen)");
const isInstalledMode=()=>installedMode.matches||(installedFullscreen.matches&&!document.fullscreenElement)||navigator.standalone||installedInThisWindow;
function paintInstall(){
  $("install").textContent=isInstalledMode()?"Instalada":"Instalar";
}
function showInstallHelp(){
  const installed=isInstalledMode();
  $("install-title").textContent=installed?"Tago Sistem ya está instalado":"Instalar Tago Sistem";
  $("install-note").textContent=installed
    ?"Ya podés abrirla desde el menú Inicio o desde la pantalla de inicio del teléfono."
    :(/Android/i.test(navigator.userAgent)
        ?"En Android, abrí esta página en Chrome y tocá ⋮ → Agregar a la pantalla principal → Instalar. Si estás dentro de otra app, primero elegí «Abrir en Chrome»."
        :"Si el navegador no abre la instalación automáticamente, usá su menú:");
  $("install-manual").hidden=!!installed;
  if(!$("install-help").open)$("install-help").showModal();
}
addEventListener("beforeinstallprompt", e=>{
  e.preventDefault();installPrompt=e;paintInstall();
});
addEventListener("appinstalled",()=>{installedInThisWindow=true;installPrompt=null;paintInstall();});
installedMode.addEventListener?.("change",paintInstall);
installedFullscreen.addEventListener?.("change",paintInstall);
document.addEventListener("fullscreenchange",paintInstall);
$("install-close").addEventListener("click",()=>$("install-help").close());
$("install").addEventListener("click",async()=>{
  if(isInstalledMode()||!installPrompt){showInstallHelp();return;}
  const prompt=installPrompt;installPrompt=null;
  try{await prompt.prompt();if(prompt.userChoice)await prompt.userChoice;}catch{showInstallHelp();}
});
paintInstall();
if(!panelWindow&&new URL(location.href).searchParams.get("instalar")==="1")showInstallHelp();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(()=>{});
circuitView=initCircuit({root:$("circuito"),ids,profiles:PROFILES,labels,clock,getState:id=>sessions[id].state,
  getRunning:()=>running,
  getSource:()=>isViewer()?($("remote-status").textContent||"Esperando la PC"):remoteSync?.owner?($("remote-status").textContent||"Simulación de esta PC"):"Simulación en este navegador"});
topologyView=initTopology({root:$("circuito"),ids,profiles:PROFILES,labels,clock,getState:id=>sessions[id].state,getRunning:()=>running});
historyView=initHistory({root:$("historial"),ids,profiles:PROFILES,isViewer});
initHomeReadings(); initEnvironments(); initCharts(); initCameras(); initWindows(); initProfile(); initOverview(); initVisualEffects(); renderValues(); renderAlerts();
$("sync-scope").textContent=sharedLocally ? "Sincronizado en este perfil del navegador" : "Solo esta ventana";
let tickQueued=false;
setInterval(()=>{
  if(tickQueued || !running || isViewer()) return;
  tickQueued=true;
  Promise.resolve(transact(()=>{
    const now=Date.now();
    if(running && now-lastTickMs>=1000){lastTickMs=now;advance(speed);}
  })).finally(()=>{tickQueued=false;});
},220);


function queueRemoteAlerts(entries) {
  if(!remoteSync?.owner || isViewer()) return;
  for(const {id,profile,time,level,title,description,area,code} of entries) outbound.set(id,{id,profile,time,level,title,description,...(code?{area,code}:{})});
  while(outbound.size>120)outbound.delete(outbound.keys().next().value);
  remoteSync.changed(entries.some(item=>item.code==="door_open" || item.code==="corte" || item.code==="test_alert"));
}
function applyRemoteCommands(commands) {
  return transact(()=>{
    const acknowledged=[];
    for(const c of commands){
      if(!c || typeof c.id!=="string" || !/^[0-9a-f-]{36}$/.test(c.id))continue;
      if(commandAcks.includes(c.id)){acknowledged.push(c.id);continue;}
      const profile=Object.hasOwn(PROFILES,c.area)?PROFILES[c.area]:null;
      const valid=(c.type==="run" && typeof c.value==="boolean") ||
        (c.type==="speed" && [1,5,20].includes(c.value)) ||
        (c.type==="test_alert" && !!profile) ||
        (c.type==="mode" && profile && ["histeresis","umbral"].includes(c.value)) ||
        (c.type==="event" && profile?.events.some(e=>e.id===c.key) && typeof c.value==="boolean") ||
        (c.type==="target" && profile?.controls.some(e=>e.id===c.key && Number.isFinite(c.value) && c.value>=e.min && c.value<=e.max));
      if(!valid)continue;
      commandAcks=[...commandAcks,c.id].slice(-32);
      acknowledged.push(c.id);
      if(c.type==="run"){running=c.value;lastTickMs=Date.now();}
      else if(c.type==="speed")speed=c.value;
      else if(c.type==="test_alert"){
        const s=sessions[c.area];
        if(publish([{id:s.origin+"-"+ ++s.seq,profile:c.area,area:c.area,code:"test_alert",
          time:s.state.time,level:"warning",title:"Alerta de prueba desde el celular",
          description:"Prueba de la simulación compartida. No es una alarma real.",seen:false}]))renderAlerts();
      }
      else if(c.type==="mode")setState(c.area,s=>setMode(s,c.value));
      else if(c.type==="target")setState(c.area,s=>setSetpoint(s,c.key,c.value));
      else if(c.type==="event" && sessions[c.area].state.activeEvents.includes(c.key)!==c.value)
        setState(c.area,s=>toggleEvent(s,c.key));
    }
    if(acknowledged.length){persist(true);renderValues();feedback("Cambio recibido desde el celular.");}
    return acknowledged;
  });
}
function initRemote() {
  const section=$("remote-sync"), form=$("remote-form"), setup=$("remote-setup"), link=$("remote-link");
  if(!section || !hub || panelWindow)return;
  section.hidden=false;
  const clearLink=()=>{link.value="";link.hidden=true;};
  let pushRole="local",lastControl=false;
  const push=wirePush({
    remote:()=>remoteSync,
    button:$("push-toggle"),description:$("push-description"),warn:text=>{$("push-result").textContent=text;}
  });
  remoteSync=createRemoteSync({
    rememberViewer:androidChrome(),
    applyCommands:applyRemoteCommands,
    commandFeedback:text=>{$("remote-control-status").hidden=false;$("remote-control-status").textContent=text;feedback(text);},
    paint({role,text,roomLabel,configured,canShare,controlLinkActive,canControl}) {
      $("remote-status").textContent=text;
      circuitView?.update();
      $("remote-room").hidden=!roomLabel;
      $("remote-room").textContent=roomLabel?"Vínculo "+roomLabel+(role==="viewer"?" · Estado de la PC":" · Esta PC comparte los cambios"):"";
      form.hidden=!configured || role!=="local";
      $("remote-copy").hidden=!canShare;
      $("remote-copy-control").hidden=!canShare;
      $("remote-test-control").hidden=!canControl;
      $("remote-revoke-control").hidden=!controlLinkActive;
      if(lastControl!==canControl){lastControl=canControl;queueMicrotask(renderValues);}
      $("remote-push-check").hidden=!canShare;
      if(!canShare){$("remote-push-status").hidden=true;$("remote-push-status").textContent="";}
      $("remote-stop").hidden=role==="local";
      if(role!=="owner")clearLink();
      pushRole=role;push.refresh(role);
    },
    enter(){
      parking=structuredClone({...simulationSnapshot(), lastTickMs});
      for(const [key,popup] of detached) { popup.close(); setDetached(key,null); }
      historyView?.render();
      renderValues();
      renderAlerts();
    },
    leave(){
      const original=parking;
      parking=null;
      historyView?.render();
      applySnapshot(original);
      restore();
      lastTickMs=Date.now();
      remoteInbox=[];remoteSeen=new Set();remoteKnown=new Set();
      renderValues();renderAlerts();
    },
    receive(packet,hadBaseline) {
      if(!packet.snapshot.data || !ids.every(id=>packet.snapshot.data[id]?.state))return false;
      applySnapshot(packet.snapshot);
      const valid=(Array.isArray(packet.alerts)?packet.alerts:[]).slice(-120).filter(item=>
        item && ids.includes(item.profile) && typeof item.id==="string" && item.id.length<=120 &&
        Number.isSafeInteger(item.time) && item.time>=0 && typeof item.level==="string" &&
        typeof item.title==="string" && typeof item.description==="string");
      const fresh=valid.filter(item=>!remoteKnown.has(item.id));
      fresh.forEach(item=>remoteKnown.add(item.id));
      if(remoteKnown.size>500)remoteKnown=new Set([...remoteKnown].slice(-250));
      remoteInbox=valid;
      renderValues();renderAlerts();
      if(hadBaseline && fresh.length){
        for(const item of fresh)notifyDevice(item);
        announceAlerts(fresh);
      }
    },
    payload:()=>({snapshot:simulationSnapshot(),alerts:[...outbound.values()]})
  });
  push.refresh(pushRole);
  form.addEventListener("submit",e=>{
    e.preventDefault();
    const secret=setup.value;setup.value="";
    remoteSync.activate(secret);
  });
  $("remote-stop").addEventListener("click",async()=>{
    $("remote-stop").disabled=true;
    try {
      if(pushRole==="viewer" && !await push.disable())return;
      if(pushRole==="owner" && remoteSync.owner && !$("remote-revoke-control").hidden){
        try{await remoteSync.revokeControl();}catch{
          $("remote-detail").textContent="No pude retirar el control del celular. Reintentá antes de salir.";
          return;
        }
      }
      outbound.clear();remoteSync.stop();
    } finally { $("remote-stop").disabled=false; }
  });
  $("remote-push-check").addEventListener("click",async()=>{
    const check=$("remote-push-check"), status=$("remote-push-status"), room=remoteSync.room;
    check.disabled=true;status.hidden=false;status.textContent="Consultando avisos de este vínculo…";
    try {
      const {devices,last}=await remoteSync.pushStatus();
      if(room!==remoteSync.room)return;
      if(devices===0){status.textContent="Este vínculo no tiene celulares con avisos activos. Abrí su enlace en Chrome para Android y activá los avisos.";return;}
      const count=devices===1?"1 celular habilitado. ":devices+" celulares habilitados. ";
      if(!last){status.textContent=count+"Todavía no se intentó enviar un aviso. Probá Puerta abierta.";return;}
      const hour=new Intl.DateTimeFormat("es-AR",{hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(last.at);
      status.textContent=count+"Último aviso ("+hour+"): "+(last.accepted>0?
        "Google aceptó "+last.accepted+" envío(s). Eso no confirma que Android los haya mostrado.":
        last.attempted>0?"Google no aceptó el aviso. Revisá la conexión y la inscripción del celular.":
        "Sin envío. Si repetiste el aviso enseguida, esperá 15 segundos y volvé a probar.");
    }catch{if(room===remoteSync.room)status.textContent="No pude consultar los avisos. Si acabás de actualizar, probá de nuevo en un momento.";}
    finally{check.disabled=false;}
  });
  $("remote-test-control").addEventListener("click",()=>{
    if(remoteSync.canControl)remoteSync.sendCommand({type:"test_alert",area:"invernadero"});
  });
  $("remote-copy-control").addEventListener("click",async()=>{
    const button=$("remote-copy-control");button.disabled=true;
    try{
      const url=await remoteSync.grantControl();
      try{await navigator.clipboard.writeText(url);$("remote-detail").textContent="Enlace privado de control copiado. Abrilo solo en tu celular.";}
      catch{link.value=url;link.hidden=false;link.select();$("remote-detail").textContent="Copiá el enlace privado de control. Quien lo tenga puede cambiar la simulación.";}
    }catch{$("remote-detail").textContent="No pude crear el enlace de control. Revisá la conexión de la PC y volvé a probar.";}
    finally{button.disabled=false;}
  });
  $("remote-revoke-control").addEventListener("click",async()=>{
    const button=$("remote-revoke-control");button.disabled=true;
    try{await remoteSync.revokeControl();clearLink();$("remote-detail").textContent="Retiraste el control del celular. El enlace de solo lectura sigue funcionando.";}
    catch{$("remote-detail").textContent="No pude retirar el control. Reintentá cuando vuelva la conexión.";}
    finally{button.disabled=false;}
  });
  $("remote-copy").addEventListener("click",async()=>{
    const url=remoteSync.share();
    if(!url)return;
    try { await navigator.clipboard.writeText(url);$("remote-detail").textContent="Enlace privado copiado. Abrilo en el celular."; }
    catch {link.value=url;link.hidden=false;link.select();$("remote-detail").textContent="Copiá este enlace privado y abrilo en el celular.";}
  });
}
initRemote();
if (!panelWindow) {initCompactConsole(); setInterval(paintSimulationClock, 90);}
