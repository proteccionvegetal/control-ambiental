
import { circuitSnapshot,HARDWARE } from "./circuit-model.js?v=1";
const digits=new Intl.NumberFormat("es-AR",{maximumFractionDigits:3});
const n=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
const val=(v,u)=>digits.format(v)+(u?" "+u:"");
const ruleText=t=>t.margin===0
  ?"Encender "+t.onOperator+" "+val(t.on,t.unit)+" · apagar "+t.offOperator+" "+val(t.off,t.unit)+" (sin banda)"
  :"Encender "+t.onOperator+" "+val(t.on,t.unit)+" · apagar "+t.offOperator+" "+val(t.off,t.unit);
function table(head, rows, caption){
  const wrap=n("div",undefined,"lc-circuit-table-wrap");
  const t=n("table"), thd=n("thead"), tr=n("tr"), tb=n("tbody");
  t.append(n("caption",caption),thd,tb);thd.append(tr);
  head.forEach(h=>{const th=n("th",h);th.scope="col";tr.append(th);});
  rows.forEach(row=>{const line=n("tr");row.forEach((v,i)=>{const cell=n(i===0?"th":"td",v);if(i===0)cell.scope="row";line.append(cell);});tb.append(line);});
  wrap.append(t);return wrap;
}
export function initCircuit({root,ids,profiles,labels,getState,clock,getRunning,getSource}){
  if(!root)return {update(){}};
  const find=id=>root.querySelector("#"+id);
  const areas=find("lc-circuit-area"), signals=find("lc-circuit-signal"), lanes=find("lc-circuit-flow"),
    live=find("lc-circuit-live"), report=find("lc-circuit-report"), reportBody=find("lc-circuit-report-body");
  const controls=find("lc-circuit-control"), record=find("lc-circuit-record"), step=find("lc-circuit-step");
  const tabs=["live","control","record","report"].map(id=>find("lc-circuit-tab-"+id));
  const panels=[live,controls,record,report];
  const compact=matchMedia("(pointer:coarse),(max-width:720px)");
  step.value=compact.matches?"input":"all";
  function applyStep(){
    const value=step.value;
    lanes.hidden=value==="rules";
    find("lc-circuit-live-rules").hidden=!(value==="rules"||value==="all");
    for(const c of lanes.children){
      if(c.classList.contains("lc-circuit-arrow"))c.hidden=value!=="all";
      else c.hidden=value!=="all"&&c.dataset.stage!==value;
    }
    lanes.classList.toggle("circuit-one-stage",value!=="all");
  }
  step.addEventListener("change",()=>{
    applyStep();
    document.dispatchEvent(new Event("tago-section-change"));
  });
  let key="", printMode=false;
  for(const id of ids)areas.add(new Option(labels[id],id));
  function selectVariables(){
    signals.replaceChildren(new Option("Todas las señales",""));
    for(const m of profiles[areas.value].metrics)signals.add(new Option(m.label,m.id));
    key="";
  }
  function areaData(){
    const id=areas.value;return circuitSnapshot(id,profiles[id],getState(id));
  }
  function stage(title,description){
    const div=n("section",undefined,"lc-circuit-stage");div.append(n("h4",title),n("p",description,"muted"));
    const list=n("ul");div.append(list);return {div,list};
  }
  function item(list,title,detail,state){
    const row=n("li",undefined,"lc-circuit-item");if(state)row.dataset.level=state;
    row.append(n("strong",title),n("span",detail));list.append(row);
  }
  function renderFlow(raw,source,running){
    const pick=signals.value;
    const input=stage("1. Entradas","Lecturas del modelo, no de sensores físicos.");
    const process=stage("2. Controlador","Reglas ON/OFF de este ambiente.");
    const output=stage("3. Salidas","Estado mostrado por el motor.");
    const data=stage("4. Tablero y alertas","La PC simula; el vínculo comparte el estado.");
    const relevant=raw.actuators.filter(x=>!pick||x.inputs.includes(pick));
    for(const s of raw.sensors.filter(s=>!pick||s.id===pick))
      item(input.list,s.label,val(s.value,s.unit)+" · "+(s.derived?"dato calculado":"sensor virtual"),"signal");
    item(input.list,"Escenarios activos",raw.events.length?raw.events.map(id=>profiles[raw.area].events.find(e=>e.id===id)?.label||id).join(" · "):"Ninguno");
    item(process.list,"Estrategia",raw.mode==="umbral"?"Umbral único":"Histéresis");
    for(const c of raw.controls.filter(c=>!pick||relevant.some(x=>x.setpoint===c.id)))item(process.list,c.label,val(c.value,c.unit));
    for(const a of relevant)item(output.list,a.label,a.on?"Encendido":"Apagado",a.on?"on":"off");
    if(!relevant.length)item(output.list,"Sin mando directo","Esta señal no acciona una salida.");
    item(data.list,"Vínculo",source);
    item(data.list,"Tiempo",clock(raw.minute)+" · "+(running?"Simulación en marcha":"En pausa"));
    item(data.list,"Alimentación",raw.powered?"Normal en el modelo":"Corte eléctrico simulado",raw.powered?"signal":"off");
    lanes.dataset.running=String(running&&raw.powered);
    lanes.replaceChildren();
    [input,process,output,data].forEach((x,i)=>{
      if(i){const edge=n("span","→","lc-circuit-arrow");edge.setAttribute("aria-hidden","true");lanes.append(edge);}
      x.div.dataset.stage=["input","logic","output","status"][i];
      lanes.append(x.div);
    });
    const rules=find("lc-circuit-live-rules");
    rules.replaceChildren(table(
      ["Salida","Datos que usa","Regla simulada","Estado"],
      relevant.map(x=>[x.label,x.inputs.map(id=>profiles[raw.area].metrics.find(m=>m.id===id)?.label||id).join(" + "),
        ruleText(x.thresholds)+(x.gate?" "+x.gate:""),x.on?"Encendido":"Apagado"]),
      "Conexiones y reglas activas"
    ));
    applyStep();
  }
  function reportData(){
    return ids.map(id=>circuitSnapshot(id,profiles[id],getState(id)));
  }
  function renderReport(){
    const raw=reportData();
    const blocks=[];
    blocks.push(n("h3","Informe técnico · Lemar Control"));
    blocks.push(n("p","Este inventario describe la simulación y una propuesta inicial de hardware. No hay sensores, relés ni equipos físicos conectados. No es un plano de cableado."));
    blocks.push(table(["Componente propuesto","Referencia o tipo","Función"],HARDWARE,"Lista preliminar de componentes físicos"));
    blocks.push(n("h4","Flujo y funcionamiento"));
    const list=n("ol");
    for(const phase of [
      "Entradas: el modelo genera lecturas simuladas y recibe escenarios como puerta abierta o corte.",
      "Control: el motor compara la lectura con el objetivo. Histéresis conserva el estado dentro de la banda; umbral único no usa banda.",
      "Salidas: el motor calcula qué equipos virtuales están encendidos. Si la simulación está en pausa, los actuadores se recalculan al avanzar.",
      "Visualización: el vínculo puede compartir lecturas y estados. La PC que ejecuta la simulación aplica cambios remotos; las alertas de Android son opcionales.",
    ])list.append(n("li",phase));
    blocks.push(list);
    for(const env of raw){
      blocks.push(n("h4",labels[env.area]+" · "+clock(env.minute)));
      blocks.push(table(["ID en el programa","Lectura o cálculo","Unidad","Rango del modelo"],env.sensors.map(m=>[m.id,m.label+(m.derived?" (calculado)":""),m.unit||"unidades",m.min+" a "+m.max]),"Sensores virtuales y señales"));
      blocks.push(table(["ID del parámetro","Objetivo actual","Rango","Paso"],env.controls.map(c=>[c.id,val(c.value,c.unit),c.min+" a "+c.max,val(c.step,c.unit)]),"Parámetros de programación"));
      blocks.push(table(["ID de salida","Equipo simulado","Entradas","Regla ON/OFF"],env.actuators.map(x=>[x.id,x.label,x.inputs.join(" + "),ruleText(x.thresholds)+(x.gate?" "+x.gate:"")]),"Actuadores virtuales"));
    }
    blocks.push(n("h4","Insumos y dimensiones que faltan confirmar"));
    blocks.push(table(["Parte","Base de propuesta","Qué medir o decidir antes de comprar"],[
      ["ESP32 y nodos","Un nodo por ambiente si se monta la propuesta de tres zonas.","Ubicación, alimentación de baja tensión, gabinete y cobertura Wi‑Fi por zona."],
      ["Servidor local","Una Raspberry Pi o PC local de prueba, no instalada.","Espacio con ventilación, alimentación estable, almacenamiento, respaldo y distancia al router."],
      ["Sensores y montaje","SHT40 para aire como ejemplo; luxómetro y sonda de humedad de sustrato según ambiente.","Ubicación y altura de muestreo, cajas, conectores y recorrido de cables por medir."],
      ["Red y datos","Router/AP, cable Ethernet opcional, fuente, tarjetas de almacenamiento y repuestos según inventario.","Probar cobertura y estimar el historial requerido antes de seleccionar Wi‑Fi o cable."],
      ["Actuadores y separación","Mando, protecciones, terminales y canalización según cada carga.","Identificar voltaje, corriente, ambiente y protecciones. No hay plano de potencia aprobado."],
      ["Medidas físicas","Sin relevamiento asignado a esta instalación en la app.","Medir largo, ancho y alto, puertas, tomas, obstáculos, recorrido de cables y distancia a Wi‑Fi. No extrapolar medidas de otros ensayos."],
    ],"Inventario preliminar y relevamiento"));
    blocks.push(n("h4","Formas de conexión propuestas"));
    blocks.push(table(["Trayecto","Interfaz","Comportamiento esperado"],[
      ["Aire → ESP32","I²C (p. ej., SHT40 para temperatura y humedad)","Una sola unidad puede informar ambas lecturas; el pinout depende de la placa elegida."],
      ["ESP32 → salidas","Salida digital hacia una etapa de mando adecuada","Las reglas se aplican en el nodo, no en la app. No se especifica cableado de potencia."],
      ["ESP32 → Raspberry Pi","Red Wi‑Fi; MQTT en la LAN","Mediciones y estado; registro local si se pierde conexión."],
      ["Raspberry Pi → Lemar Control","Puente HTTPS por implementar","Envía datos y confirmaciones a la app; no abrir el broker a Internet."],
      ["App → ESP32","Orden autenticada de ida y confirmación de vuelta","Se muestra el valor aplicado solo una vez confirmado. El nodo conserva reglas locales si no hay red."],
    ],"Bus, red y aplicación"));
    reportBody.replaceChildren(...blocks);
  }
  function update(force=false){
    if(!controls.hidden){
      const raw=areaData(), source=getSource(), running=getRunning();
      const next=JSON.stringify([raw,source,running,signals.value]);
      if(force||key!==next){key=next;renderFlow(raw,source,running);}
    }else if(force&&!report.hidden)renderReport();
  }
  function show(index){
    tabs.forEach((tab,i)=>{tab.setAttribute("aria-selected",String(i===index));tab.tabIndex=i===index?0:-1;});
    panels.forEach((panel,i)=>{panel.hidden=i!==index;});update(true);
    document.dispatchEvent(new Event("tago-section-change"));
  }
  tabs.forEach((tab,i)=>{
    tab.addEventListener("click",()=>show(i));
    tab.addEventListener("keydown",e=>{
      if(!["ArrowRight","ArrowLeft","Home","End"].includes(e.key))return;
      const next=e.key==="Home"?0:e.key==="End"?tabs.length-1:(i+(e.key==="ArrowRight"?1:tabs.length-1))%tabs.length;e.preventDefault();show(next);tabs[next].focus();
    });
  });
  areas.addEventListener("change",()=>{selectVariables();update(true);});
  signals.addEventListener("change",()=>update(true));
  find("lc-circuit-print").addEventListener("click",()=>{
    renderReport();printMode=true;document.body.classList.add("lc-print-circuit");window.print();
  });
  window.addEventListener("afterprint",()=>{if(printMode){printMode=false;document.body.classList.remove("lc-print-circuit");}});
  find("lc-circuit-download").addEventListener("click",()=>{
    const data={mode:"simulation",hardwareConnected:false,ambientes:reportData(),physicalComponents:HARDWARE};
    const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    const a=n("a");a.href=href;a.download="tago-sistem-circuito-simulado.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),2500);
  });
  selectVariables();
  return {update};
}