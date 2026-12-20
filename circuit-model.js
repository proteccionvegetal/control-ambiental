
// Original functional diagram for Lemar Control; no physical pinout is implied.
export const RULES = Object.freeze({
  calefaccion:{inputs:["temperatura"],setpoint:"temperatura",direction:"below",margin:0.5,unit:"°C"},
  enfriamiento:{inputs:["temperatura"],setpoint:"temperatura",direction:"above",margin:0.5,unit:"°C",gate:"Se bloquea si la calefacción está encendida."},
  lampara:{inputs:["luz"],setpoint:"luz",direction:"below",margin:300,unit:"lx",gate:"Usa luz natural estimada, no la lectura total. Solo con luz diurna, salvo oficina: requiere ocupación."},
  ventilacion:{inputs:["humedad"],setpoint:"humedad",direction:"above",margin:2,unit:"puntos porcentuales"},
  riego:{inputs:["suelo"],setpoint:"suelo",direction:"below",margin:2,unit:"puntos porcentuales"},
  humidificacion:{inputs:["humedad"],setpoint:"humedad",direction:"below",margin:2,unit:"puntos porcentuales"},
  deshumidificacion:{inputs:["humedad"],setpoint:"humedad",direction:"above",margin:2,unit:"puntos porcentuales",gate:"Se bloquea si la humidificación está encendida."},
});
const round=n=>Number(n.toFixed(3));
export function threshold(rule, objective, strategy, area, id) {
  const margin=strategy==="umbral"?0:area==="oficina"&&id==="lampara"?25:rule.margin;
  const above=rule.direction==="above", offset=above?margin:-margin;
  return {objective,margin,unit:rule.unit,on:round(objective+offset),off:round(objective-offset),onOperator:above?">":"<",offOperator:above?"≤":"≥"};
}
export function circuitSnapshot(area, profile, state) {
  const powered=!state.activeEvents.includes("corte");
  const actuators=profile.actuators.map(a=>{
    const rule=RULES[a.id];
    const gate=a.id==="lampara"&&area==="oficina"?[...rule.inputs,"ocupacion"]:rule.inputs;
    return {...a,inputs:gate,setpoint:rule.setpoint,thresholds:threshold(rule,state.setpoints[rule.setpoint],state.mode,area,a.id),
      on:state.actuators[a.id]===true,gate:rule.gate||""};
  });
  const sensors=profile.metrics.map(m=>({...m,value:state.values[m.id],routes:actuators.filter(a=>a.inputs.includes(m.id)).map(a=>a.id),derived:m.id==="consumo"||m.id==="ocupacion"}));
  return {area,minute:state.time,mode:state.mode,powered,events:[...state.activeEvents],controls:profile.controls.map(c=>({...c,value:state.setpoints[c.id]})),sensors,actuators};
}
export const HARDWARE = Object.freeze([
  ["Nodo de control por ambiente","Ejemplo: ESP32 o controlador local equivalente.","Medir y aplicar reglas en la red local, aun sin Internet."],
  ["Temperatura y humedad del aire","Sensor combinado; SHT40 es un ejemplo de la referencia.","Medir las dos variables del aire."],
  ["Luz y humedad del sustrato","Luxómetro digital; sensor de sustrato solo para el invernadero.","Estimar iluminación y decidir cuándo regar."],
  ["Entradas auxiliares","Contacto de puerta y detección de corte; ocupación opcional para la oficina.","Confirmar puerta, alimentación y presencia. Hoy son escenarios o valores del modelo."],
  ["Actuadores y mando de potencia","Calefacción, refrigeración, luces, ventilación, riego y control de humedad según el ambiente.","Seleccionar interfaces y protecciones según la placa y las cargas reales; aún no asignadas."],
  ["Red y registro","Red local; MQTT y un servidor local son opciones, no servicios instalados aquí.","Enviar mediciones y registrar estados sin depender de la nube para el control."],
]);
