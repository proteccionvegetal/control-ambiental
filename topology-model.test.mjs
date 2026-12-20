
import test from "node:test";
import assert from "node:assert/strict";
import {newNode,setWifi,publishSample} from "./topology-model.js";
const state={time:1,activeEvents:[],values:{temperatura:24.236,humedad:63},setpoints:{temperatura:25},actuators:{calefaccion:false}};
test("simulated packets carry only the diagram data, queue offline and recover in order",()=>{
  const n=newNode();
  assert.deepEqual(setWifi(n,false),[]);
  for(let i=0;i<32;i++)assert.equal(publishSample(n,"invernadero",state).delivered.length,0);
  assert.equal(n.queue.length,30);
  assert.equal(n.lost,2);
  assert.equal(n.registered,0);
  const got=setWifi(n,true);
  assert.equal(got.length,30);
  assert.equal(got[0].content.paquete,3);
  assert.equal(got.at(-1).content.paquete,32);
  assert.deepEqual(got.at(-1).content.lecturas,{temperatura:24.24,humedad:63});
  assert.equal(got[0].topic,"lemar/demo/invernadero/telemetria");
  assert.equal(n.queue.length,0);
  assert.equal(n.registered,30);
  assert.equal(publishSample(n,"invernadero",state).delivered.length,1);
  assert.equal(n.registered,31);
});