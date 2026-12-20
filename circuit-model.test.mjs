
import test from "node:test";
import assert from "node:assert/strict";
import { PROFILES,createState,step,toggleEvent } from "./engine.js";
import { RULES,threshold,circuitSnapshot } from "./circuit-model.js";
test("all three diagrams match the engine outputs and mark simulated measurements",()=>{
 for(const [id,p] of Object.entries(PROFILES)){
   const state=step(createState(id)), diagram=circuitSnapshot(id,p,state);
   assert.deepEqual(diagram.sensors.map(x=>x.id),p.metrics.map(x=>x.id));
   assert.deepEqual(diagram.actuators.map(x=>[x.id,x.on]),p.actuators.map(x=>[x.id,state.actuators[x.id]]));
   const cut=step(toggleEvent(state,"corte"));
   const result=circuitSnapshot(id,p,cut);
   assert.equal(result.powered,false);
   assert.ok(result.actuators.every(x=>!x.on));
 }
});
test("temperature hysteresis, unique threshold and office light margin",()=>{
 const c=threshold(RULES.calefaccion,25,"histeresis","invernadero","calefaccion");
 assert.deepEqual([c.on,c.off,c.onOperator,c.offOperator],[24.5,25.5,"<","≥"]);
 const h=threshold(RULES.ventilacion,65,"umbral","invernadero","ventilacion");
 assert.deepEqual([h.on,h.off,h.onOperator,h.offOperator],[65,65,">","≤"]);
 assert.equal(threshold(RULES.lampara,400,"histeresis","oficina","lampara").margin,25);
});