
/** Emulación original del transporte, no abre conexiones MQTT, Wi-Fi ni GPIO. */
const QUEUE_LIMIT=30;
export const WIFI_DEFAULT=true;
export const LAB_SENSORS=Object.freeze({
  temperatura:["SHT40 · aire","I²C"],
  humedad:["SHT40 · aire","I²C · misma unidad que temperatura"],
  luz:["Luxómetro digital por definir","I²C si se elige un módulo compatible"],
  suelo:["Sensor de humedad de sustrato por definir","Entrada ADC o digital según el módulo"],
  ocupacion:["Ocupación calculada en el modelo","Sensor de presencia opcional, no configurado"],
  consumo:["Consumo estimado por el modelo","Medidor real opcional, no configurado"],
});
export function newNode() {
  return {wifi:WIFI_DEFAULT,queue:[],seq:0,registered:0,lost:0,last:null,received:null};
}
const round=v=>Number.isFinite(v)?Math.round(v*100)/100:null;
export function telemetry(area,state,id){
  return {
    topic:"lemar/demo/"+area+"/telemetria",
    content:{simulacion:true,paquete:id,minuto:state.time,lecturas:Object.fromEntries(Object.entries(state.values).map(([k,v])=>[k,round(v)])),
      objetivos:Object.fromEntries(Object.entries(state.setpoints).map(([k,v])=>[k,round(v)])),
      salidas:Object.fromEntries(Object.entries(state.actuators).map(([k,v])=>[k,v===true])),escenarios:[...state.activeEvents]},
  };
}
export function setWifi(node,enabled){
  node.wifi=enabled;
  return enabled?flush(node):[];
}
function flush(node){
  const delivered=node.queue.splice(0);
  node.registered+=delivered.length;
  if(delivered.length)node.received=delivered.at(-1);
  return delivered;
}
export function publishSample(node,area,state){
  const msg=telemetry(area,state,++node.seq);
  node.last=msg;
  node.queue.push(msg);
  if(node.queue.length>QUEUE_LIMIT){node.queue.shift();node.lost++;}
  return {sample:msg,delivered:node.wifi?flush(node):[]};
}
