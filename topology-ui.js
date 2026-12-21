
import { LAB_SENSORS,newNode,publishSample,setWifi } from "./topology-model.js?v=1";
const NS="http://www.w3.org/2000/svg";
function svg(tag,attrs={},text){
  const el=document.createElementNS(NS,tag);
  Object.entries(attrs).forEach(([key,value])=>el.setAttribute(key,value));
  if(text!==undefined)el.textContent=text;
  return el;
}
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
const color={sample:"#ffc87a",radio:"#ff843f",data:"#80d7db",command:"#aab4f7",act:"#84d5a2"};
const number=new Intl.NumberFormat("es-AR",{maximumFractionDigits:1});
const machineText=[
 ["Sensores → ESP32","SHT40 propuesto para aire por I²C. El luxómetro y el sensor de humedad del sustrato dependen del módulo elegido; DS18B20 mide temperatura, no humedad."],
 ["ESP32 → salidas","El ESP32 aplicaría la regla local y ordenaría los actuadores mediante una interfaz de mando aislada. El dibujo no asigna pines ni conecta cargas."],
 ["ESP32 → router → Raspberry Pi","Los datos irían por Wi‑Fi al broker MQTT en la red local. La Pi o una PC equivalente puede alojar supervisión, historial y el conector con la app."],
 ["Raspberry Pi → app","En el diseño propuesto, un puente HTTPS enviaría lecturas y estados al servicio de Tago Sistem. El tablero actual es una simulación web sin esa integración física."],
 ["App → Raspberry Pi → ESP32","El objetivo pedido viaja de vuelta. El nodo lo valida, aplica y confirma. Sin red, conserva su último valor confirmado; no se debe presentar una orden pendiente como aplicada."],
];
export function initTopology({root,ids,profiles,labels,getState,getRunning,clock}){
  const scope=root?.querySelector("#lc-topology");if(!scope)return {update(){}};
  const f=id=>root.querySelector("#"+id);
  const area=f("lc-topology-area"), canvas=f("lc-topology-svg"), status=f("lc-topology-status"), wifiButton=f("lc-topology-wifi");
  const payload=f("lc-topology-payload"), conn=f("lc-topology-connections"), code=f("lc-topology-code"), trail=f("lc-topology-log");
  const phone=matchMedia("(pointer:coarse),(max-width:720px)"), landscape=matchMedia("(orientation:landscape)"), reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const nodes=new Map(ids.map(id=>[id,newNode()])), seen=new Map(), knownAlert=new Map(), store=[];
  const g=new Map(), paths=new Map();
  let mounted=false, visible=true, lastRefresh=null, animCount=0;
  for(const id of ids)area.add(new Option(labels[id],id));
  for(const [h,t] of machineText){const li=el("li");li.append(el("strong",h),el("span",t));f("lc-topology-explainer").append(li);}
  function card(key,x,y,w,h,title,subtitle){
    const box=svg("g",{class:"lc-net-node"});
    box.append(svg("rect",{x,y,width:w,height:h,rx:8}),
      svg("text",{x:x+9,y:y+20,class:"lc-net-title"},title));
    const note=svg("text",{x:x+9,y:y+38,class:"lc-net-small"},subtitle);
    box.append(note);canvas.append(box);g.set(key,{x,y,w,h,box,note});
  }
  const left=k=>{const a=g.get(k);return [a.x,a.y+a.h/2];};
  const right=k=>{const a=g.get(k);return [a.x+a.w,a.y+a.h/2];};
  const top=k=>{const a=g.get(k);return [a.x+a.w/2,a.y];};
  const bottom=k=>{const a=g.get(k);return [a.x+a.w/2,a.y+a.h];};
  function edge(key,a,b,type="",dy=false){
    const mid=dy?(a[1]+b[1])/2:(a[0]+b[0])/2;
    const d=dy?"M"+a.join(" ")+" V"+mid+" H"+b[0]+" V"+b[1]:"M"+a.join(" ")+" H"+mid+" V"+b[1]+" H"+b[0];
    const path=svg("path",{d,class:"lc-net-edge "+type});
    canvas.insertBefore(path,canvas.querySelector(".lc-net-node"));
    paths.set(key,{path,d});
  }
  function layout(){
    canvas.replaceChildren();g.clear();paths.clear();animCount=0;
    const mobile=phone.matches, wide=mobile&&landscape.matches, selected=area.value;
    canvas.setAttribute("viewBox",mobile?(wide?"0 0 688 110":"0 0 352 217"):"0 0 1090 441");
    canvas.dataset.compact=String(mobile);
    canvas.append(svg("title",{},"Red simulada ESP32, Wi‑Fi, Raspberry Pi y aplicación"));
    if(mobile){
      const point=(col,row)=>[7+col*(wide?113:116),7+row*(wide?55:53)];
      const put=(key,col,row,title,note)=>card(key,...point(col,row),105,42,title,note);
      put(selected+":s",0,0,"Sensores","Entradas");
      put(selected+":m",1,0,"ESP32","Control local");
      put(selected+":r",2,0,"Salidas","Equipos virtuales");
      if(wide){
        put(selected+":w",0,1,"Wi‑Fi","Red local");put("pi",1,1,"Raspberry Pi","Servidor");
        put("broker",2,1,"MQTT","Broker");put("rules",3,1,"Node-RED","Reglas");
        put("db",3,0,"InfluxDB","Registro");put("graf",4,0,"Grafana","Vista local");
        put("bridge",4,1,"Puente HTTPS","Propuesto");put("app",5,1,"Tago Sistem","App / PC / web");
      }else{
        put(selected+":w",2,1,"Wi‑Fi","Red local");put("pi",1,1,"Raspberry Pi","Servidor");
        put("broker",0,1,"MQTT","Broker");put("rules",0,2,"Node-RED","Reglas");
        put("db",1,2,"InfluxDB","Registro");put("graf",2,2,"Grafana","Vista local");
        put("bridge",0,3,"Puente HTTPS","Propuesto");put("app",1,3,"Tago Sistem","App / PC / web");
      }
      edge(selected+":in",right(selected+":s"),left(selected+":m"));
      edge(selected+":out",right(selected+":m"),left(selected+":r"),"lc-net-act");
      edge(selected+":air",bottom(selected+":m"),top(selected+":w"),"lc-net-wifi",true);
      edge(selected+":wifi",wide?right(selected+":w"):left(selected+":w"),wide?left("pi"):right("pi"),"lc-net-wifi");
    }else{
      canvas.append(svg("rect",{x:516,y:22,width:553,height:310,rx:14,class:"lc-net-serverbox"}),
        svg("text",{x:17,y:28,class:"lc-net-zone"},"CONTROL LOCAL · NODO POR AMBIENTE"),
        svg("text",{x:537,y:49,class:"lc-net-zone"},"SERVIDOR LOCAL PROPUESTO"));
      ids.forEach((id,i)=>{
        const y=76+i*118;
        canvas.append(svg("text",{x:18,y:y-11,class:"lc-net-caption"},labels[id]));
        card(id+":s",18,y,121,52,"Sensores","SHT40 / entradas");
        card(id+":m",155,y,109,52,"ESP32","Control local");
        card(id+":r",280,y-14,115,48,"Actuadores","Mandos virtuales");
        card(id+":w",280,y+42,115,48,"Wi‑Fi","Red local");
        edge(id+":in",right(id+":s"),left(id+":m"));
        edge(id+":out",right(id+":m"),left(id+":r"),"lc-net-act");
        edge(id+":air",right(id+":m"),left(id+":w"),"lc-net-wifi");
      });
      card("pi",540,88,150,54,"Raspberry Pi / PC","Servidor local");
      card("broker",721,88,130,54,"MQTT","Broker");
      card("rules",883,88,151,54,"Node-RED","Reglas / avisos");
      card("db",721,206,130,54,"InfluxDB","Registro opcional");
      card("graf",883,206,151,54,"Grafana","Panel local");
      card("bridge",721,363,130,54,"Puente HTTPS","No conectado");
      card("app",883,363,151,54,"Tago Sistem","App / PC / web");
      for(const id of ids)edge(id+":wifi",right(id+":w"),left("pi"),"lc-net-wifi");
    }
    if(mobile){
      edge("broker",wide?right("pi"):left("pi"),wide?left("broker"):right("broker"));
      edge("rules",wide?right("broker"):bottom("broker"),wide?left("rules"):top("rules"),"",!wide);
      edge("store",wide?top("rules"):right("rules"),wide?bottom("db"):left("db"),"",wide);
      edge("graf",right("db"),left("graf"));
      edge("gateway",wide?right("rules"):bottom("rules"),wide?left("bridge"):top("bridge"),"lc-net-cloud",!wide);
      edge("app",right("bridge"),left("app"),"lc-net-cloud");
    }else{
      edge("broker",right("pi"),left("broker"));
      edge("rules",right("broker"),left("rules"));
      edge("store",bottom("rules"),top("db"),"",true);
      edge("graf",right("db"),left("graf"));
      edge("gateway",bottom("rules"),top("bridge"),"lc-net-cloud",true);
      edge("app",right("bridge"),left("app"),"lc-net-cloud");
    }
    lastRefresh=null;paint();
  }
  function setNode(k,text,style){
    const d=g.get(k);if(!d)return;
    d.note.textContent=text;
    d.box.classList.toggle("off",style==="off");
    d.box.classList.toggle("on",style==="on");
  }
  function record(text){store.unshift(text);store.splice(6);}
  function animate(keys,tone=color.data,reverse=false){
    if(reduce.matches||document.hidden||!visible||animCount>21)return;
    // One marker per segment, staggered in order; a broken edge never gets a marker.
    keys.forEach((key,i)=>{
      const part=paths.get(key);if(!part||part.path.classList.contains("down"))return;
      const dot=svg("circle",{r:3.6,fill:tone,visibility:"hidden"});
      let path=part.d;
      if(reverse){
        const coords=path.match(/[A-Z][^A-Z]+/g);
        if(coords?.length<2)return;
        const p=part.path, steps=16,length=p.getTotalLength();
        path=Array.from({length:steps+1},(_,j)=>{const node=p.getPointAtLength(length*(1-j/steps));return (j?"L":"M")+node.x+" "+node.y;}).join(" ");
      }
      const motion=svg("animateMotion",{path,dur:".32s",begin:"indefinite",fill:"remove"});
      dot.append(svg("set",{attributeName:"visibility",to:"visible",begin:"indefinite",dur:".32s"}),motion);
      canvas.append(dot);animCount++;
      if(typeof motion.beginElementAt==="function")motion.beginElementAt(i*.20);
      if(typeof dot.firstChild.beginElementAt==="function")dot.firstChild.beginElementAt(i*.20);
      setTimeout(()=>{if(dot.isConnected){dot.remove();animCount=Math.max(0,animCount-1);}},i*200+420);
    });
  }
  function advance(id,force=false){
    const s=getState(id), node=nodes.get(id);
    const stamp=s.time;
    if(!force&&seen.has(id)&&seen.get(id)===stamp)return;
    const first=!seen.has(id);
    seen.set(id,stamp);
    if(!force&&first)return;
    // Modelled outage stops the node from emitting telemetry; the Wi-Fi toggle is separate.
    if(s.activeEvents.includes("corte"))return;
    const tx=publishSample(node,id,s);
    animate([id+":in",id+":out"],color.sample);
    if(tx.delivered.length){
      animate([id+":air",id+":wifi","broker","rules","store","graf"],color.data);
      if(force||id===area.value)record(labels[id]+": paquete "+tx.sample.content.paquete+" · recibido por la Raspberry simulada.");
    }else if(force||id===area.value)record(labels[id]+": paquete "+tx.sample.content.paquete+" · retenido sin Wi‑Fi.");
    const warning=s.alerts?.find(entry=>entry.level==="warning");
    const unique=warning?[warning.time,warning.title,warning.doorOpenCount].join("|"):"";
    if(unique&&node.wifi&&knownAlert.get(id)!==unique){
      knownAlert.set(id,unique);
      animate(["gateway","app"],color.radio);
      if(id===area.value)record(labels[id]+": ruta de aviso propuesta · "+warning.title+".");
    }
  }
  function paint(){
    const id=area.value, current=nodes.get(id), s=getState(id);
    for(const k of ids){
      const x=nodes.get(k), st=getState(k), on=Object.values(st.actuators).filter(Boolean).length;
      const power=!st.activeEvents.includes("corte");
      setNode(k+":s",number.format(st.values.temperatura)+" °C · "+number.format(st.values.humedad)+" % HR",power?"on":"off");
      setNode(k+":m",!power?"Sin energía":x.queue.length+" en cola",power?"on":"off");
      setNode(k+":r",on+" salidas activas",on?"on":"");
      setNode(k+":w",x.wifi?"Enlace virtual":"Corte simulado",x.wifi?"on":"off");
      for(const name of [k+":air",k+":wifi"])paths.get(name)?.path.classList.toggle("down",!x.wifi||!power);
    }
    setNode("db",[...nodes.values()].reduce((s,n)=>s+n.registered,0)+" paquetes virtuales","");
    wifiButton.setAttribute("aria-checked",String(current.wifi));
    const power=!s.activeEvents.includes("corte");
    const wifi=power?(current.wifi?"Wi‑Fi en línea":"Wi‑Fi cortado"):"Sin energía";
    status.textContent=wifi+" · "+current.queue.length+" en cola · "+current.registered+" recibidos"+(current.lost?" · "+current.lost+" descartados":"");
    status.title=labels[id]+" · "+clock(s.time);
    payload.textContent=current.last?current.last.topic+"\n"+JSON.stringify(current.last.content,null,2):"Todavía no hay paquetes. Avanzá la simulación o elegí «Generar paquete de prueba».";
    const seq=store.join("\n");
    if(lastRefresh!==seq){lastRefresh=seq;trail.replaceChildren(...store.map(x=>el("li",x)));}
  }
  function connections(){
    const id=area.value;
    conn.replaceChildren(...profiles[id].metrics.map(m=>{
      const [part,bus]=LAB_SENSORS[m.id];
      const row=el("li");
      row.append(el("strong",m.label+" · "+part),el("span",bus));
      return row;
    }));
  }
  wifiButton.addEventListener("click",()=>{
    const id=area.value,node=nodes.get(id), state=getState(id), goingUp=!node.wifi;
    const sent=goingUp&&state.activeEvents.includes("corte")?(node.wifi=true,[]):setWifi(node,goingUp);
    if(sent.length)animate([id+":air",id+":wifi","broker","rules","store","graf"],color.data);
    record(labels[id]+": "+(node.wifi?"Wi‑Fi restablecido; "+sent.length+" enviados":"Wi‑Fi cortado; el modelo local sigue"));
    paint();
  });
  f("lc-topology-sample").addEventListener("click",()=>{
    if(getState(area.value).activeEvents.includes("corte"))record(labels[area.value]+": no salió un paquete por el corte eléctrico simulado.");
    else advance(area.value,true);
    paint();
  });
  f("lc-topology-command").addEventListener("click",()=>{
    const id=area.value, node=nodes.get(id), s=getState(id);
    if(!node.wifi||s.activeEvents.includes("corte"))record(labels[id]+": orden de demostración no confirmada; el nodo está fuera de línea.");
    else {
      animate(["app","gateway","rules","broker",id+":wifi",id+":air"],color.command,true);
      setTimeout(()=>animate([id+":air",id+":wifi","broker","rules","gateway","app"],color.act),1450);
      record(labels[id]+": recorrido ilustrado de orden y confirmación. No se cambió ningún objetivo.");
    }
    paint();
  });
  area.addEventListener("change",()=>{connections();layout();});
  phone.addEventListener?.("change",layout);
  landscape.addEventListener?.("change",layout);
  if("IntersectionObserver" in window){
    const o=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;});o.observe(canvas);
  }
  f("lc-topology-code-open").addEventListener("toggle",async(e)=>{
    if(!e.currentTarget.open||code.dataset.loaded)return;
    code.dataset.loaded="1";
    try{const r=await fetch("./topology-model.js?v=1");if(!r.ok)throw Error();code.textContent=await r.text();}
    catch{delete code.dataset.loaded;code.textContent="No pude cargar el código. Probá abrir el archivo directamente.";}
  });
  connections();layout();mounted=true;
  return {update(){
    if(!mounted || root.closest("[hidden]"))return;
    for(const id of ids)advance(id);
    paint();
  }};
}