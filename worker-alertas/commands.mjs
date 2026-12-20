
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const areaEvents=Object.freeze({
  invernadero:["calor","puerta","corte","sequia","nubosidad"],
  camara:["calor","puerta","corte","seco"],
  oficina:["calor","puerta","corte","reunion","persiana"],
});
const keys=Object.freeze({
  invernadero:{temperatura:[10,35],humedad:[30,90],luz:[100,30000],suelo:[20,80]},
  camara:{temperatura:[10,35],humedad:[30,90],luz:[100,30000]},
  oficina:{temperatura:[10,35],luz:[100,1500]},
});
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
export const validId=x=>typeof x==="string"&&uuid.test(x);
export function cleanCommand(x){
  if(!plain(x)||!validId(x.id))return null;
  const {id,type,area,key,value}=x;
  if(type==="run"||type==="speed"){
    if(Object.keys(x).length!==3)return null;
    if(type==="run"?typeof value!=="boolean":![1,5,20].includes(value))return null;
    return {id,type,value};
  }
  if(typeof area!=="string"||!Object.hasOwn(areaEvents,area))return null;
  if(type==="test_alert")return Object.keys(x).length===3?{id,type,area}:null;
  if(type==="mode")return Object.keys(x).length===4&&["histeresis","umbral"].includes(value)?{id,type,area,value}:null;
  if(Object.keys(x).length!==5 || typeof key!=="string")return null;
  if(type==="event")return areaEvents[area].includes(key)&&typeof value==="boolean"?{id,type,area,key,value}:null;
  if(type==="target" && Object.hasOwn(keys[area],key)){
    const [min,max]=keys[area][key];
    if(Number.isFinite(value)&&value>=min&&value<=max)return {id,type,area,key,value};
  }
  return null;
}