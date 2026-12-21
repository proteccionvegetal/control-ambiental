import { initCompactConsole } from "./tago-console.js?v=1";
import {consoleScale,makeReadingDial,simulationClock} from './console-face.js?v=1';
import { initHistory } from './historial-ui.js?v=2';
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
      photoDraft=photo;paintAvatars();$("profile-fee…19165 tokens truncated…nApp:
  mostrar objetivo pedido y objetivo aplicado por separado
  si falta confirmación: mostrar pendiente o sin conexión</code></pre>
      </details>
    </section>
    <div class="lc-circuit-filters">
      <label>Ambiente <select id="lc-circuit-area"></select></label>
      <label>Señal para seguir <select id="lc-circuit-signal"></select></label>
    </div>
    <div id="lc-circuit-flow" class="lc-circuit-flow"></div>
    <div id="lc-circuit-live-rules"></div>
    <p class="muted lc-circuit-note">El estado de la salida refleja el último cálculo del motor. Si pausaste la simulación, avanzá un minuto para recalcularla; un corte simulado apaga las salidas en el siguiente paso.</p>
  </div>
  <div id="lc-circuit-report" role="tabpanel" aria-labelledby="lc-circuit-tab-report" hidden>
    <div class="lc-circuit-tools"><button id="lc-circuit-print" type="button">Imprimir / guardar PDF</button><button id="lc-circuit-download" type="button">Descargar datos JSON</button></div>
    <div id="lc-circuit-report-body"></div>
  </div>
</section>
<section id="historial" class="panel lc-history" aria-labelledby="lc-h-title">
 <header class="section-top"><div><span class="eyebrow">REGISTRO AMBIENTAL · SIMULACIÓN</span><h2 id="lc-h-title">Historial y ciclos de cultivo</h2></div></header>
 <p class="muted">Usa el calendario virtual del simulador, no mediciones de sensores reales. Las lecturas y los ciclos se guardan en este navegador. No se rellenan los días sin datos.</p>
 <form id="lc-h-form" class="lc-h-form">
   <div class="lc-h-fields">
    <label>Ambiente<select id="lc-h-zone"></select></label>
    <label>Variable<select id="lc-h-metric"></select></label>
    <label>Agrupar por<select id="lc-h-group"><option value="day">Día</option><option value="month">Mes</option><option value="year">Año</option><option value="cycle">Ciclo completo</option></select></label>
    <label>Desde<input type="date" id="lc-h-from" required></label>
    <label>Hasta<input type="date" id="lc-h-to" required></label>
   </div>
   <details class="lc-h-cycle" open><summary>Ciclo de cultivo y rangos</summary>
    <div class="lc-h-fields">
     <label>Ciclo guardado<select id="lc-h-cycle"></select></label>
     <label>Cultivo / nombre del ciclo<input id="lc-h-name" maxlength="80" placeholder="Ej.: Maíz · primavera"></label>
     <label>Etapa (opcional)<input id="lc-h-stage" maxlength="80" placeholder="Ej.: VE a V3"></label>
     <label>Límite inferior<input type="number" step="any" inputmode="decimal" id="lc-h-low"></label>
     <label>Límite superior<input type="number" step="any" inputmode="decimal" id="lc-h-high"></label>
    </div>
    <p class="muted">Los límites son opcionales y se guardan para cada variable. Unidad actual: <strong id="lc-h-unit"></strong>. Cargá los valores de tu protocolo; la app no supone rangos agronómicos.</p>
    <button id="lc-h-save" type="button">Guardar ciclo</button>
   </details>
   <div class="lc-h-actions"><button type="submit" id="lc-h-apply">Graficar y analizar</button><button type="button" id="lc-h-today">Últimos 30 días simulados</button></div>
 </form>
 <p id="lc-h-error" class="lc-h-notice" role="status"></p>
 <p id="lc-h-status" class="muted" aria-live="polite"></p>
 <div id="lc-h-data" class="lc-h-data"></div>
 <div id="lc-h-legend" class="lc-h-legend" hidden><span>Mínima</span><span>Media</span><span>Máxima</span></div>
 <div id="lc-h-plot" class="lc-h-plot"></div>
 <p id="lc-h-analysis" class="muted"></p>
 <details id="lc-h-table" class="lc-h-table" hidden><summary>Ver tabla de valores</summary><div class="lc-h-scroll">
  <table><thead><tr><th scope="col">Período</th><th scope="col">Mínima</th><th scope="col">Media</th><th scope="col">Máxima</th><th scope="col">Lecturas</th><th scope="col">Días con datos</th></tr></thead><tbody id="lc-h-rows"></tbody></table>
 </div></details>
 <details class="lc-h-method"><summary>Cómo se calcula</summary><p class="muted">La media es el promedio de las lecturas disponibles, no el promedio de la mínima y la máxima. Los cortes de día, mes y año siguen el calendario virtual. Si reiniciás un ambiente, el registro anterior queda y la nueva corrida empieza en un nuevo día virtual. Se conservan hasta cinco años simulados por ambiente; vincular otro dispositivo no copia este historial.</p></details>
</section>
<div class="layout">
<section class="panel trend" id="curvas" aria-labelledby="trend-title"><div class="section-top"><div><span class="eyebrow">TELEMETRÍA</span><h2 id="trend-title">Todas las curvas</h2></div><a href="#camaras">Ir a cámaras</a></div><p id="chart-note" class="muted">Hasta 90 minutos simulados. Cada variable conserva su propia escala y unidad.</p><div id="chart"></div></section>
<section class="panel camera-panel" id="camaras" aria-labelledby="camera-title"><div class="section-top"><div><span class="eyebrow">VISTA REMOTA · DEMO</span><h2 id="camera-title">Cámaras</h2></div></div><p class="muted">Vistas ilustradas. No son video en vivo: no hay cámaras conectadas ni grabación.</p><div id="camera-grid" class="camera-grid"></div></section>
<section class="panel inbox" id="bandeja" aria-labelledby="inbox-title"><div class="section-top"><div><span class="eyebrow">BANDEJA</span><h2 id="inbox-title">Alertas <span id="unread" class="badge" aria-label="no leídas">0</span></h2></div><div class="alert-filters"><select id="alert-zone" aria-label="Filtrar por ambiente" hidden></select><select id="alert-status" aria-label="Filtrar por estado"><option value="all">Todas</option><option value="new">Sin revisar</option><option value="seen">Revisadas</option></select><button id="ack-all" type="button">Marcar visibles como revisadas</button></div></div><p class="muted" id="alert-scope"></p><div class="device-actions"><button id="device-alerts" class="lc-switch" type="button" role="switch" aria-label="Avisos del dispositivo" aria-checked="false">Avisos del dispositivo</button><button id="device-test" type="button" disabled>Probar aviso</button></div><p id="device-note" class="muted" role="status">Los avisos locales requieren usar este dispositivo. Para recibirlos en otro, usá Vínculo PC y celular.</p><ol id="alerts" class="alerts"></ol><p id="new-announcement" class="visually-hidden" aria-live="polite"></p></section>
</div></main></div><aside id="alert-notice" class="alert-notice" aria-label="Aviso reciente" hidden><div class="alert-notice-copy"><span id="alert-notice-label"></span><strong id="alert-notice-text"></strong></div><a id="alert-notice-inbox" href="#bandeja">Ver alertas</a><button id="alert-notice-dismiss" type="button" aria-label="Cerrar aviso">×</button></aside><dialog id="profile-dialog" aria-labelledby="profile-title"><header class="profile-head"><div><span class="eyebrow">PERSONALIZACIÓN</span><h2 id="profile-title">Mi perfil</h2></div><button id="profile-close" type="button" aria-label="Cerrar perfil">Cerrar</button></header><p class="muted">El nombre, la foto y el color se guardan solo en este navegador. Este perfil no inicia sesión ni concede permisos.</p><form id="profile-form"><div class="photo-editor"><span class="avatar"><img alt="" data-profile-photo hidden><span data-profile-initials>LC</span></span><div><label for="profile-upload">Foto de perfil (opcional)</label><input id="profile-upload" type="file" accept="image/jpeg,image/png,image/webp"><button id="profile-remove" type="button">Quitar foto</button></div></div><label class="profile-field">Nombre visible<input id="profile-name" maxlength="42" autocomplete="nickname" placeholder="Operador local"></label><label class="profile-field">Área o etiqueta<input id="profile-area" maxlength="38" placeholder="Ej.: Invernadero"></label><fieldset class="theme-picker"><legend>Color del tablero</legend><div><button type="button" data-color="jade" aria-pressed="false"><i></i>Jade</button><button type="button" data-color="lima" aria-pressed="false"><i></i>Lima</button><button type="button" data-color="cian" aria-pressed="false"><i></i>Cian</button><button type="button" data-color="ambar" aria-pressed="false"><i></i>Naranja neón</button><button type="button" data-color="violeta" aria-pressed="false"><i></i>Violeta</button><button type="button" data-color="fucsia" aria-pressed="false"><i></i>Fucsia</button></div></fieldset><p id="profile-feedback" class="muted" role="status"></p><button id="profile-save" type="submit">Guardar perfil</button></form></dialog>
<footer><span>TAGO SISTEM · SIMULACIÓN AMBIENTAL</span><a href="./documentacion.html">Cómo funciona</a></footer>
<dialog id="install-help" aria-labelledby="install-title"><header class="profile-head"><div><span class="eyebrow">ACCESO DIRECTO</span><h2 id="install-title">Instalar Tago Sistem</h2></div><button id="install-close" type="button" aria-label="Cerrar ayuda de instalación">Cerrar</button></header><p id="install-note" class="muted">Si el navegador no abre la instalación automáticamente, usá su menú:</p><ul id="install-manual" class="install-manual"><li><strong>Chrome en PC:</strong> ⋮ → Transmitir, guardar y compartir → Instalar página como app.</li><li><strong>Edge en PC:</strong> ⋯ → Aplicaciones → Instalar este sitio como una aplicación.</li><li><strong>Chrome en Android:</strong> ⋮ → Agregar a la pantalla principal → Instalar.</li><li><strong>Safari en iPhone:</strong> Compartir → Agregar a pantalla de inicio.</li></ul><p class="muted">Si ya la instalaste en Windows, buscá Tago Sistem en el menú Inicio.</p></dialog><noscript>Activá JavaScript para usar el simulador.</noscript>
<script src="./config.js?v=tago1"></script>
<script src="./brand-intro.js?v=consola1" defer></script>
<script src="./sync-origin.js?v=door1"></script>
<script type="module" src="./control-app.js?v=tago1"></script>
</body>
</html>
